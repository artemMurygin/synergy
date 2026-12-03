import type { PinoLogger } from 'nestjs-pino';
import { PRICE_POLICY_RAG_CONFIG } from '../../price-policy-rag.config';
import type { EmbeddingClientPort } from '../../domain/ports/embedding-client.port';
import type { CatalogDictionaries } from '../../domain/catalog-dictionaries';
import type { CatalogDictionaryReaderPort } from '../../domain/ports/catalog-dictionary-reader.port';
import type { RerankerPort } from '../../domain/ports/reranker.port';
import type { CatalogSearchQueryPort } from '../../domain/ports/catalog-search-query.port';
import type { CardData, CatalogCard } from '../../domain/search/catalog-card';
import { isExplicitProgramRequest, isProgramRequest } from '../../domain/search/program-request';
import { buildCards } from '../build-cards';
import type { RelatedCoursesFinder } from '../related-courses-finder';
import { withTimeout } from '../with-timeout';
import {
    CatalogFilter,
    CatalogFilterError,
    type CatalogFilterInput,
    type CatalogKind,
} from '../../domain/search/catalog-filter';
import { shouldIncludeRelaxHints, type RelaxHints } from '../../domain/search/relax-hints';
import type { CandidateRef } from '../../domain/search/rrf';
import type { DegradedStep, Facets, SearchOutcome } from '../../domain/search/search-outcome';

export interface SearchCatalogInput {
    readonly query?: string;
    readonly kind: CatalogKind;
    readonly filters: CatalogFilterInput;
    readonly sort: 'relevance' | 'price_asc' | 'title';
    readonly limit: number;
}

/** Длительность шагов конвейера, мс (0, если шаг не выполнялся). */
export interface SearchTimings {
    readonly embeddingMs: number;
    readonly facetsMs: number;
    readonly sqlMs: number;
    readonly rerankMs: number;
    readonly totalMs: number;
}

export interface SearchCatalogResult extends SearchOutcome {
    readonly timings: SearchTimings;
}

export interface SearchCatalogOptions {
    /** Модель эмбеддингов документов; запрос считается той же моделью. */
    readonly embeddingModel: string;
    readonly embeddingTimeoutMs?: number;
    readonly rerankTimeoutMs?: number;
    readonly rerankCandidates?: number;
}

type Clock = () => number;
const now: Clock = () => performance.now();

const TOPIC_DIRECTIONS = 3;

/** Фильтры-значения справочников: имя в инструменте, поле входа, справочник. */
const DICTIONARY_FILTERS = [
    ['level', 'level', 'programLevels'],
    ['admission_base', 'admissionBase', 'admissionBases'],
    ['course_kind', 'courseKind', 'courseKinds'],
] as const;

/** Неизвестный код справочника - ошибка с допустимыми кодами из БД, а не пустая выдача. */
function assertKnownDictionaryCodes(
    filters: CatalogFilterInput,
    dictionaries: CatalogDictionaries,
): void {
    for (const [name, field, dictionary] of DICTIONARY_FILTERS) {
        const known = dictionaries.codes[dictionary];
        const unknown = (filters[field] ?? []).filter((code) => !known.includes(code));
        if (unknown.length === 0) continue;
        throw new CatalogFilterError(
            `filters.${name}: недопустимое значение ${unknown.map((c) => `«${c}»`).join(', ')}. ` +
                `Допустимо: ${known.join(', ')}.`,
        );
    }
}

/** Тема без query: до трёх самых частых направлений найденных программ (при равенстве - по порядку выдачи). */
function topDirections(programs: readonly CardData[]): string {
    const counts = new Map<string, number>();
    for (const program of programs) {
        const direction = program.details?.direction?.trim();
        if (direction !== undefined && direction !== '')
            counts.set(direction, (counts.get(direction) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOPIC_DIRECTIONS)
        .map(([direction]) => direction)
        .join(', ');
}

/** Тема, когда у найденных программ нет направлений: названия первых программ. */
function topTitles(programs: readonly { readonly title: string }[]): string {
    return programs
        .slice(0, TOPIC_DIRECTIONS)
        .map((item) => item.title)
        .join(', ');
}

/** Поиск по каталогу (D5): эмбеддинг и фасеты параллельно, RRF в SQL, реранкинг, карточки. */
export class SearchCatalogUseCase {
    constructor(
        private readonly search: CatalogSearchQueryPort,
        private readonly dictionaries: CatalogDictionaryReaderPort,
        /** null - нет ключа OpenRouter: шаг пропускается. */
        private readonly embeddings: EmbeddingClientPort | null,
        /** null - нет ключа OpenRouter: шаг пропускается. */
        private readonly reranker: RerankerPort | null,
        private readonly logger: PinoLogger,
        private readonly options: SearchCatalogOptions,
        /** null - подбор подходящих курсов выключен. */
        private readonly related: RelatedCoursesFinder | null = null,
    ) {
        this.logger.setContext(SearchCatalogUseCase.name);
    }

    async execute(input: SearchCatalogInput): Promise<SearchCatalogResult> {
        const started = now();
        const query = input.query?.trim() === '' ? undefined : input.query?.trim();
        const dictionaries = await this.dictionaries.read();
        assertKnownDictionaryCodes(input.filters, dictionaries);
        const filter = CatalogFilter.create(input.kind, input.filters, query);
        await this.assertKnownOrganisations(filter.entity.organisation);
        const degraded: DegradedStep[] = [];

        let embeddingMs = 0;
        let facetsMs = 0;
        let sqlMs: number;
        let rerankMs = 0;

        const timedFacets = async (): Promise<{ total: number; facets: Facets }> => {
            const t = now();
            const result = await this.search.countFacets(filter);
            facetsMs = now() - t;
            return result;
        };

        let refs: CandidateRef[];
        let queryVector: readonly number[] | null = null;
        /** Подбор курсов, запущенный параллельно с основным поиском (запрос явно о программах). */
        let earlyRelated: Promise<readonly CatalogCard[]> | null = null;
        let facetsResult: { total: number; facets: Facets };

        if (query === undefined) {
            facetsResult = await timedFacets();
            const t = now();
            refs = await this.search.findFiltered(
                filter,
                input.sort === 'title' ? 'title' : 'price_asc',
                input.limit,
            );
            sqlMs = now() - t;
        } else {
            const embeddingPromise = this.embedQuery(query, degraded, (ms) => {
                embeddingMs = ms;
            });
            const [vector, facets] = await Promise.all([embeddingPromise, timedFacets()]);
            facetsResult = facets;
            queryVector = vector;
            if (isExplicitProgramRequest(filter)) {
                // Ищутся только программы: курсов в основной выдаче нет.
                earlyRelated = this.findRelated(query, vector, []);
            }

            const t = now();
            const candidates = await this.search.findCandidates(
                filter,
                query,
                vector,
                this.options.embeddingModel,
                this.options.rerankCandidates ?? PRICE_POLICY_RAG_CONFIG.base.rerankCandidates,
            );
            sqlMs = now() - t;

            let ordered: readonly CandidateRef[] = candidates;
            if (candidates.length > 1) {
                ordered = await this.rerank(query, candidates, degraded, (ms) => {
                    rerankMs = ms;
                });
            } else if (this.reranker === null) {
                degraded.push('rerank');
            }
            refs = ordered.slice(0, input.limit);
        }

        const t = now();
        const cardData = await this.search.loadCards(refs, filter);
        sqlMs += now() - t;
        const results = buildCards(refs, cardData, query, dictionaries.formatGroups);
        const relatedCourses = await (earlyRelated ??
            this.findRelatedAfter(filter, cardData, refs, query, queryVector));

        let relaxHints: RelaxHints | undefined;
        if (shouldIncludeRelaxHints(facetsResult.total) && filter.hasFilters) {
            relaxHints = await this.search.countRelaxHints(filter);
        }

        return {
            results,
            total: facetsResult.total,
            facets: facetsResult.facets,
            ...(relatedCourses.length > 0 ? { relatedCourses } : {}),
            ...(relaxHints ? { relaxHints } : {}),
            ...(filter.skippedKind ? { skippedKind: filter.skippedKind } : {}),
            degraded,
            timings: { embeddingMs, facetsMs, sqlMs, rerankMs, totalMs: now() - started },
        };
    }

    /** Подбор после основной выдачи: тема без текста запроса берётся из найденных программ. */
    private async findRelatedAfter(
        filter: CatalogFilter,
        cardData: readonly CardData[],
        refs: readonly CandidateRef[],
        query: string | undefined,
        queryVector: readonly number[] | null,
    ): Promise<readonly CatalogCard[]> {
        if (this.related === null) return [];
        const programs = refs.flatMap((ref) => {
            const item = cardData.find((data) => data.id === ref.id);
            return item?.kind === 'program' && item.sourceId !== null ? [item] : [];
        });
        if (!isProgramRequest(filter, programs.length > 0)) return [];
        const topic = query ?? (topDirections(programs) || topTitles(programs));
        return this.findRelated(
            topic,
            query === undefined ? null : queryVector,
            refs.map((ref) => ref.id),
        );
    }

    private findRelated(
        topic: string,
        queryVector: readonly number[] | null,
        excludeIds: readonly string[],
    ): Promise<readonly CatalogCard[]> {
        if (this.related === null) return Promise.resolve([]);
        return this.related.find({ topic, queryVector, excludeIds }).catch((err: unknown) => {
            this.logger.warn({ step: 'related-courses', err }, 'Подходящие курсы недоступны');
            return [];
        });
    }

    /** Неизвестное название организации - ошибка со списком допустимых, а не пустая выдача. */
    private async assertKnownOrganisations(names: readonly string[] | undefined): Promise<void> {
        if (names === undefined || names.length === 0) return;
        const known = await this.search.listOrganisationNames();
        const unknown = names.filter((name) => !known.includes(name));
        if (unknown.length === 0) return;
        throw new CatalogFilterError(
            `filters.organisation: неизвестная организация ${unknown.map((n) => `«${n}»`).join(', ')}. ` +
                `Допустимо: ${known.join(', ')}.`,
        );
    }

    private async embedQuery(
        query: string,
        degraded: DegradedStep[],
        setMs: (ms: number) => void,
    ): Promise<readonly number[] | null> {
        if (this.embeddings === null) {
            degraded.push('embedding');
            return null;
        }
        const client = this.embeddings;
        const t = now();
        try {
            const { vectors } = await withTimeout(
                this.options.embeddingTimeoutMs ?? PRICE_POLICY_RAG_CONFIG.base.embeddingTimeoutMs,
                (signal) => client.embed([query], signal),
            );
            return vectors[0] ?? null;
        } catch (err) {
            degraded.push('embedding');
            this.logger.warn(
                { step: 'embedding', err },
                'Эмбеддинг запроса недоступен, поиск только по BM25',
            );
            return null;
        } finally {
            setMs(now() - t);
        }
    }

    private async rerank(
        query: string,
        candidates: readonly (CandidateRef & { summary: string })[],
        degraded: DegradedStep[],
        setMs: (ms: number) => void,
    ): Promise<readonly CandidateRef[]> {
        if (this.reranker === null) {
            degraded.push('rerank');
            return candidates;
        }
        const reranker = this.reranker;
        const t = now();
        try {
            const scores = await withTimeout(
                this.options.rerankTimeoutMs ?? PRICE_POLICY_RAG_CONFIG.base.rerankTimeoutMs,
                (signal) =>
                    reranker.rerank(
                        query,
                        candidates.map((c) => c.summary),
                        candidates.length,
                        signal,
                    ),
            );
            const order: number[] = [];
            for (const { index } of [...scores].sort((a, b) => b.score - a.score)) {
                if (index < candidates.length && !order.includes(index)) order.push(index);
            }
            // Документы, не вернувшиеся из реранкера, остаются в порядке RRF в конце.
            candidates.forEach((_, index) => {
                if (!order.includes(index)) order.push(index);
            });
            return order.map((index) => candidates[index]);
        } catch (err) {
            degraded.push('rerank');
            this.logger.warn({ step: 'rerank', err }, 'Реранкинг недоступен, порядок RRF');
            return candidates;
        } finally {
            setMs(now() - t);
        }
    }
}
