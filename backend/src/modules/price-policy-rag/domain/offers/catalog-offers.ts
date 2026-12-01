import type { CatalogDocument } from './catalog-document';

export type PricePeriod = 'first_year' | 'course';

/** Диапазон цены; инвариант min <= max. */
export interface PriceRange {
    readonly min: number;
    readonly max: number;
    readonly period: PricePeriod;
}

export interface ProgramPrice {
    readonly kind: 'standard' | 'guarantee';
    readonly firstYear: number | null;
    readonly nextYears: number | null;
}

export interface CoursePrice {
    readonly kind: 'full' | 'installment' | 'lump_sum';
    readonly amount: number | null;
}

export interface ProgramOffer {
    readonly kind: 'program';
    readonly studyFormat: string | null;
    readonly admissionBase: string | null;
    readonly tariff: null;
    readonly duration: string | null;
    readonly hours: null;
    readonly notes: string | null;
    readonly prices: readonly ProgramPrice[];
}

export interface CourseOffer {
    readonly kind: 'course';
    readonly studyFormat: string | null;
    readonly tariff: string | null;
    readonly hours: number | null;
    readonly duration: string | null;
    readonly notes: string | null;
    readonly prices: readonly CoursePrice[];
}

export type CatalogOffer = ProgramOffer | CourseOffer;

export interface CatalogOffers {
    readonly sourceId: string;
    readonly kind: 'program' | 'course';
    readonly title: string;
    readonly priceRange: PriceRange | null;
    readonly offers: readonly CatalogOffer[];
    readonly documents: readonly CatalogDocument[];
}
