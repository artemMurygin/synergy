import { describe, expect, it } from 'vitest';
import { AnalyticsSql } from '../../../application/analytics/analytics-sql';
import { ArgumentInvalidError } from '../../../../../shared/errors';

describe('AnalyticsSql', () => {
    it('обрезает пробелы по краям', () => {
        expect(AnalyticsSql.of('  select 1 from sm_days \n').text).toBe('select 1 from sm_days');
    });

    it('принимает границы 10 и 8000 символов', () => {
        expect(AnalyticsSql.of('x'.repeat(10)).text).toHaveLength(10);
        expect(AnalyticsSql.of('x'.repeat(8000)).text).toHaveLength(8000);
    });

    it('отклоняет короче 10 после trim', () => {
        expect(() => AnalyticsSql.of('   select 1   ')).toThrow(ArgumentInvalidError);
        expect(() => AnalyticsSql.of('')).toThrow(ArgumentInvalidError);
    });

    it('отклоняет длиннее 8000', () => {
        expect(() => AnalyticsSql.of('x'.repeat(8001))).toThrow(ArgumentInvalidError);
    });
});
