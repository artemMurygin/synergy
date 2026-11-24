import type { PinoLogger } from 'nestjs-pino';
import { PRICE_POLICY_RAG_CONFIG } from '../../price-policy-rag.config';
import type { EmbeddingClientPort } from '../../domain/ports/embedding-client.port';
import type { RerankerPort } from '../../domain/ports/reranker.port';
import type { CatalogSearchQueryPort } from '../../domain/ports/catalog-search-query.port';
import { buildWhyLine } from '../../domain/search/why-line';
import { buildProgramCardDetails } from '../../domain/search/program-card-details';
import { formatPrice } from '../../domain/search/card-price';
import type { CatalogCard, CardData } from '../../domain/search/catalog-card';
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

/** Запускает шаг с тайм-аутом; abort-сигнал передаётся шагу. */
async function withTimeout<T>(
    timeoutMs: number,
    run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
        controller.abort();
    }, timeoutMs);
    try {
        return await Promise.race([
            run(controller.signal),
            new Promise<never>((_resolve, reject) => {
                controller.signal.addEventListener(
                    'abort',
                    () => {
                        reject(new Error(`тайм-аут ${String(timeoutMs)} мс`));
                    },
                    { once: true },
                );
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/** Поиск по каталогу (D5): эмбеддинг и фасеты параллельно, RRF в SQL, реранкинг, карточки. */
export class SearchCatalogUseCase {
    constructor(
        private readonly search: CatalogSearchQueryPort,
        /** null - нет ключа OpenRouter: шаг пропускается. */
        private readonly embeddings: EmbeddingClientPort | null,
        /** null - нет ключа OpenRouter: шаг пропускается. */
        private readonly reranker: RerankerPort | null,
        private readonly logger: PinoLogger,
        private readonly options: SearchCatalogOptions,
    ) {
        this.logger.setContext(SearchCatalogUseCase.name);
    }

    async execute(input: SearchCatalogInput): Promise<SearchCatalogResult> {
        const started = now();
        const query = input.query?.trim() === '' ? undefined : input.query?.trim();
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
        const results = this.buildCards(refs, cardData, query);

        let relaxHints: RelaxHints | undefined;
        if (shouldIncludeRelaxHints(facetsResult.total) && filter.hasFilters) {
            relaxHints = await this.search.countRelaxHints(filter);
        }

        return {
            results,
            total: facetsResult.total,
            facets: facetsResult.facets,
            ...(relaxHints ? { relaxHints } : {}),
            ...(filter.skippedKind ? { skippedKind: filter.skippedKind } : {}),
            degraded,
            timings: { embeddingMs, facetsMs, sqlMs, rerankMs, totalMs: now() - started },
        };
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

    private buildCards(
        refs: readonly CandidateRef[],
        data: readonly CardData[],
        query: string | undefined,
    ): CatalogCard[] {
        const byId = new Map(data.map((item) => [item.id, item]));
        const cards: CatalogCard[] = [];
        for (const ref of refs) {
            const item = byId.get(ref.id);
            if (item === undefined || item.sourceId === null) continue;
            const details =
                item.kind === 'program' && item.details !== undefined
                    ? buildProgramCardDetails(item.details, {
                          notesMaxChars: PRICE_POLICY_RAG_CONFIG.base.cardNotesMaxChars,
                      })
                    : undefined;
            cards.push({
                kind: item.kind,
                sourceId: item.sourceId,
                title: item.title,
                subtitle: item.subtitle,
                organisation: item.organisation,
                formats: item.formats,
                price: formatPrice(item.priceMin, item.priceMax, item.kind),
                why: buildWhyLine(item.summary, query),
                ...(details ? { details } : {}),
            });
        }
        return cards;
    }
}
