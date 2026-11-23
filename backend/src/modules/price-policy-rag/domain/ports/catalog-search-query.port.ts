import type { CardData } from '../search/catalog-card';
import type { CatalogFilter } from '../search/catalog-filter';
import type { RelaxHints } from '../search/relax-hints';
import type { CandidateRef, RankedCandidate } from '../search/rrf';
import type { Facets } from '../search/search-outcome';

export interface FacetsResult {
    readonly total: number;
    readonly facets: Facets;
}

/** Запросы поиска по каталогу (read side). */
export abstract class CatalogSearchQueryPort {
    /** Фильтр, BM25, вектор и RRF одним запросом. Без вектора - только BM25. */
    abstract findCandidates(
        filter: CatalogFilter,
        query: string,
        queryVector: readonly number[] | null,
        embeddingModel: string,
        limit: number,
    ): Promise<RankedCandidate[]>;

    /** Выборка без запроса. */
    abstract findFiltered(
        filter: CatalogFilter,
        sort: 'price_asc' | 'title',
        limit: number,
    ): Promise<CandidateRef[]>;

    abstract countFacets(filter: CatalogFilter): Promise<FacetsResult>;

    abstract loadCards(refs: readonly CandidateRef[], filter: CatalogFilter): Promise<CardData[]>;

    abstract countRelaxHints(filter: CatalogFilter): Promise<RelaxHints>;

    /** Названия всех организаций каталога (для проверки фильтра organisation). */
    abstract listOrganisationNames(): Promise<string[]>;
}
