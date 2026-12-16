import { describe, expect, it } from 'vitest';
import { AnalyticsQueryLimits } from '../../../application/analytics/analytics-query-limits';
import { ArgumentInvalidError } from '../../../../../shared/errors';

const valid = { maxRows: 200, timeoutMs: 5000, workMemMb: 32, cellMaxChars: 300 };

describe('AnalyticsQueryLimits', () => {
    it('хранит положительные целые', () => {
        const limits = AnalyticsQueryLimits.of(valid);
        expect(limits).toMatchObject(valid);
    });

    it.each(['maxRows', 'timeoutMs', 'workMemMb', 'cellMaxChars'] as const)(
        'отклоняет 0, отрицательное и дробное для %s',
        (key) => {
            for (const bad of [0, -1, 1.5, Number.NaN]) {
                expect(() => AnalyticsQueryLimits.of({ ...valid, [key]: bad })).toThrow(
                    ArgumentInvalidError,
                );
            }
        },
    );
});
