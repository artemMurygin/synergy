import type { CatalogCard } from './catalog-card';
import type { SkippedKind } from './catalog-filter';
import type { RelaxHints } from './relax-hints';

export interface FacetValue {
    readonly value: string;
    readonly count: number;
}

/** Фасеты отфильтрованного множества: до 10 значений на группу, по убыванию. */
export interface Facets {
    readonly kind: readonly FacetValue[];
    readonly level: readonly FacetValue[];
    readonly formatGroup: readonly FacetValue[];
    readonly organisation: readonly FacetValue[];
    readonly courseKind: readonly FacetValue[];
}

export type DegradedStep = 'embedding' | 'rerank';

/** Ответ поиска. */
export interface SearchOutcome {
    readonly results: readonly CatalogCard[];
    readonly total: number;
    readonly facets: Facets;
    readonly relaxHints?: RelaxHints;
    readonly skippedKind?: SkippedKind;
    /** Подходящие курсы к высшему образованию (D8); поля нет, если курсов нет. */
    readonly relatedCourses?: readonly CatalogCard[];
    readonly degraded: readonly DegradedStep[];
}
