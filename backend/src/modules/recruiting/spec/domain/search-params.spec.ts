import { describe, expect, it } from 'vitest';
import { InvalidSearchParamsError } from '../../domain/errors';
import { SEARCH_PARAM_KEYS, SearchParams } from '../../domain/search-params';

describe('SearchParams', () => {
    it('accepts whitelisted keys', () => {
        const params = SearchParams.create({ text: 'ВЭД', area: '1', experience: 'between3And6' });
        expect(params.toRecord()).toEqual({ text: 'ВЭД', area: '1', experience: 'between3And6' });
    });

    it.each(['page', 'per_page'])('rejects %s', (key) => {
        expect(() => SearchParams.create({ text: 'x', [key]: 1 })).toThrow(
            InvalidSearchParamsError,
        );
    });

    it('lists allowed keys in the error', () => {
        try {
            SearchParams.create({ bogus: 'x' });
            expect.unreachable();
        } catch (error: unknown) {
            expect(error).toBeInstanceOf(InvalidSearchParamsError);
            const message = error instanceof Error ? error.message : '';
            expect(message).toContain('bogus');
            for (const key of SEARCH_PARAM_KEYS) expect(message).toContain(key);
        }
    });

    it('exposes the full whitelist', () => {
        expect([...SEARCH_PARAM_KEYS]).toEqual([
            'text',
            'area',
            'experience',
            'salary_from',
            'salary_to',
            'currency',
            'age_from',
            'age_to',
            'gender',
            'education_level',
            'employment',
            'schedule',
            'period',
            'order_by',
            'label',
            'professional_role',
            'relocation',
            'citizenship',
            'job_search_status',
        ]);
    });
});
