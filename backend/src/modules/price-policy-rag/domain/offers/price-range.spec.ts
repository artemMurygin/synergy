import { describe, expect, it } from 'vitest';
import type { CourseOffer, ProgramOffer } from './catalog-offers';
import { buildPriceRange } from './price-range';

const program = (prices: ProgramOffer['prices']): ProgramOffer => ({
    kind: 'program',
    studyFormat: null,
    admissionBase: null,
    tariff: null,
    duration: null,
    hours: null,
    notes: null,
    prices,
});
const course = (prices: CourseOffer['prices']): CourseOffer => ({
    kind: 'course',
    studyFormat: null,
    tariff: null,
    hours: null,
    duration: null,
    notes: null,
    prices,
});

describe('buildPriceRange', () => {
    it('программа: first_year по обычным ценам, гарантия не учитывается', () => {
        const range = buildPriceRange('program', [
            program([
                { kind: 'standard', firstYear: 460000, nextYears: 425000 },
                { kind: 'guarantee', firstYear: 900000, nextYears: null },
            ]),
            program([{ kind: 'standard', firstYear: 180000, nextYears: null }]),
        ]);
        expect(range).toEqual({ min: 180000, max: 460000, period: 'first_year' });
    });

    it('курс: full, иначе lump_sum', () => {
        const range = buildPriceRange('course', [
            course([
                { kind: 'full', amount: 50000 },
                { kind: 'lump_sum', amount: 10 },
            ]),
            course([
                { kind: 'installment', amount: 1 },
                { kind: 'lump_sum', amount: 30000 },
            ]),
        ]);
        expect(range).toEqual({ min: 30000, max: 50000, period: 'course' });
    });

    it('нет цен — null', () => {
        expect(buildPriceRange('program', [])).toBeNull();
        expect(
            buildPriceRange('program', [
                program([{ kind: 'standard', firstYear: null, nextYears: 5 }]),
            ]),
        ).toBeNull();
        expect(
            buildPriceRange('course', [course([{ kind: 'installment', amount: 5 }])]),
        ).toBeNull();
    });
});
