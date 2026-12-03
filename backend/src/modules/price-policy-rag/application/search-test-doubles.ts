import {
    catalogDictionariesFromSeed,
    type CatalogDictionaries,
} from '../domain/catalog-dictionaries';
import { CatalogDictionaryReaderPort } from '../domain/ports/catalog-dictionary-reader.port';
import type { CatalogId } from '../domain/catalog-id';
import type { DetailsEntity } from '../domain/details/details-sections';
import {
    CatalogDetailsQueryPort,
    type SectionGroup,
    type SectionsById,
} from '../domain/ports/catalog-details-query.port';
import {
    CatalogSearchQueryPort,
    type FacetsResult,
} from '../domain/ports/catalog-search-query.port';
import { RerankerPort, type RerankScore } from '../domain/ports/reranker.port';
import type { CardData } from '../domain/search/catalog-card';
import type { CatalogFilter } from '../domain/search/catalog-filter';
import type { RelaxHints } from '../domain/search/relax-hints';
import type { CandidateRef, RankedCandidate } from '../domain/search/rrf';

const EMPTY_FACETS: FacetsResult = {
    total: 0,
    facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
};

export interface InMemoryCatalogSearchData {
    readonly candidates?: readonly RankedCandidate[];
    /** Кандидаты запроса с filter.kind = 'course' (подходящие курсы); иначе берутся `candidates`. */
    readonly courseCandidates?: readonly RankedCandidate[];
    readonly filtered?: readonly CandidateRef[];
    readonly facets?: FacetsResult;
    readonly cards?: readonly CardData[];
    readonly relaxHints?: RelaxHints;
    readonly organisations?: readonly string[];
}

export interface FindCandidatesCall {
    readonly filter: CatalogFilter;
    readonly query: string;
    readonly queryVector: readonly number[] | null;
    readonly embeddingModel: string;
    readonly limit: number;
}

/** Порт поиска на заданных данных; фиксирует вызовы. Фильтры в памяти не применяются. */
export class InMemoryCatalogSearchQuery extends CatalogSearchQueryPort {
    readonly findCandidatesCalls: FindCandidatesCall[] = [];
    readonly findFilteredCalls: { filter: CatalogFilter; sort: string; limit: number }[] = [];
    readonly countFacetsCalls: CatalogFilter[] = [];
    readonly loadCardsCalls: { refs: readonly CandidateRef[]; filter: CatalogFilter }[] = [];
    readonly countRelaxHintsCalls: CatalogFilter[] = [];

    constructor(private readonly data: InMemoryCatalogSearchData = {}) {
        super();
    }

    findCandidates(
        filter: CatalogFilter,
        query: string,
        queryVector: readonly number[] | null,
        embeddingModel: string,
        limit: number,
    ): Promise<RankedCandidate[]> {
        this.findCandidatesCalls.push({ filter, query, queryVector, embeddingModel, limit });
        const source =
            filter.kind === 'course' && this.data.courseCandidates !== undefined
                ? this.data.courseCandidates
                : (this.data.candidates ?? []);
        return Promise.resolve(source.slice(0, limit));
    }

    findFiltered(
        filter: CatalogFilter,
        sort: 'price_asc' | 'title',
        limit: number,
    ): Promise<CandidateRef[]> {
        this.findFilteredCalls.push({ filter, sort, limit });
        return Promise.resolve((this.data.filtered ?? []).slice(0, limit));
    }

    listOrganisationNames(): Promise<string[]> {
        return Promise.resolve([...(this.data.organisations ?? ['Синергия'])]);
    }

    countFacets(filter: CatalogFilter): Promise<FacetsResult> {
        this.countFacetsCalls.push(filter);
        return Promise.resolve(this.data.facets ?? EMPTY_FACETS);
    }

    loadCards(refs: readonly CandidateRef[], filter: CatalogFilter): Promise<CardData[]> {
        this.loadCardsCalls.push({ refs, filter });
        const byId = new Map((this.data.cards ?? []).map((card) => [card.id, card]));
        const cards = refs.flatMap((ref) => {
            const card = byId.get(ref.id);
            return card === undefined ? [] : [card];
        });
        return Promise.resolve(cards);
    }

    countRelaxHints(filter: CatalogFilter): Promise<RelaxHints> {
        this.countRelaxHintsCalls.push(filter);
        return Promise.resolve(this.data.relaxHints ?? { withoutFilter: {}, unknownValues: {} });
    }
}

export type FakeRerankerMode = 'reverse' | 'fail' | 'timeout';

/**
 * Реранкер-заглушка: 'reverse' - обратный порядок, 'fail' - ошибка,
 * 'timeout' - ждёт, пока signal не прервётся, и отклоняет промис.
 */
export class FakeReranker extends RerankerPort {
    readonly calls: { query: string; documents: readonly string[]; topN: number }[] = [];

    constructor(private mode: FakeRerankerMode = 'reverse') {
        super();
    }

    setMode(mode: FakeRerankerMode): void {
        this.mode = mode;
    }

    rerank(
        query: string,
        documents: readonly string[],
        topN: number,
        signal: AbortSignal,
    ): Promise<RerankScore[]> {
        this.calls.push({ query, documents, topN });
        if (this.mode === 'fail') return Promise.reject(new Error('rerank failed'));
        if (this.mode === 'timeout') {
            return new Promise<RerankScore[]>((_resolve, reject) => {
                const abort = (): void => {
                    reject(new Error('rerank timeout'));
                };
                if (signal.aborted) abort();
                else signal.addEventListener('abort', abort, { once: true });
            });
        }
        const scores = documents
            .map((_, index) => ({ index, score: index / Math.max(documents.length, 1) }))
            .reverse();
        return Promise.resolve(
            scores.slice(0, topN).map((item, rank) => ({ ...item, score: 1 - rank * 0.01 })),
        );
    }
}

export interface InMemoryDetailsRecord {
    readonly entity: DetailsEntity;
    readonly sourceId: string;
    /** Внутренний id. */
    readonly id: string;
    readonly sections: SectionsById extends Map<string, infer V> ? V : never;
}

/** Порт деталей на заданных записях; фиксирует вызовы loadSections. */
export class InMemoryCatalogDetailsQuery extends CatalogDetailsQueryPort {
    readonly loadSectionsCalls: {
        entity: DetailsEntity;
        ids: readonly string[];
        groups: readonly SectionGroup[];
    }[] = [];

    constructor(private readonly records: readonly InMemoryDetailsRecord[] = []) {
        super();
    }

    resolveIds(entity: DetailsEntity, ids: readonly CatalogId[]): Promise<Map<string, string>> {
        const found = new Map<string, string>();
        for (const { sourceId } of ids) {
            const record = this.records.find(
                (item) => item.entity === entity && item.sourceId === sourceId,
            );
            if (record) found.set(sourceId, record.id);
        }
        return Promise.resolve(found);
    }

    loadSections(
        entity: DetailsEntity,
        ids: readonly string[],
        groups: readonly SectionGroup[],
    ): Promise<SectionsById> {
        this.loadSectionsCalls.push({ entity, ids, groups });
        const result: SectionsById = new Map();
        for (const id of ids) {
            const record = this.records.find((item) => item.entity === entity && item.id === id);
            if (record) result.set(id, record.sections);
        }
        return Promise.resolve(result);
    }
}

/** Справочники из заданного значения (по умолчанию seed) без БД. */
export class StaticDictionaryReader extends CatalogDictionaryReaderPort {
    constructor(private readonly value: CatalogDictionaries = catalogDictionariesFromSeed()) {
        super();
    }

    read(): Promise<CatalogDictionaries> {
        return Promise.resolve(this.value);
    }

    readFresh(): Promise<CatalogDictionaries> {
        return Promise.resolve(this.value);
    }
}
