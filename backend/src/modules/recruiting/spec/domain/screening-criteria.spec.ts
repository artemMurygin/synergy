import { describe, expect, it } from 'vitest';
import { InvalidScreeningCriteriaError } from '../../domain/errors';
import { ScreeningCriteria } from '../../domain/screening-criteria';

describe('ScreeningCriteria', () => {
    it('creates with mustHave only', () => {
        const criteria = ScreeningCriteria.create({ mustHave: ['ВЭД 3 года'] });
        expect(criteria.mustHave).toEqual(['ВЭД 3 года']);
        expect(criteria.niceToHave).toEqual([]);
        expect(criteria.dealBreakers).toEqual([]);
    });

    it('creates with niceToHave only', () => {
        expect(ScreeningCriteria.create({ niceToHave: ['английский'] }).niceToHave).toEqual([
            'английский',
        ]);
    });

    it('requires at least one mustHave or niceToHave', () => {
        expect(() => ScreeningCriteria.create({ dealBreakers: ['стоп'] })).toThrow(
            InvalidScreeningCriteriaError,
        );
        expect(() => ScreeningCriteria.create({})).toThrow(InvalidScreeningCriteriaError);
    });

    it('rejects empty items', () => {
        expect(() => ScreeningCriteria.create({ mustHave: ['  '] })).toThrow(
            InvalidScreeningCriteriaError,
        );
    });

    it('rejects items longer than 300 characters', () => {
        expect(() => ScreeningCriteria.create({ mustHave: ['a'.repeat(301)] })).toThrow(
            InvalidScreeningCriteriaError,
        );
        expect(ScreeningCriteria.create({ mustHave: ['a'.repeat(300)] }).mustHave).toHaveLength(1);
    });
});
