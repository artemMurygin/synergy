import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { MetricGrade } from './metric-grade.value-object';

describe('MetricGrade', () => {
    it('keeps value and description', () => {
        const grade = new MetricGrade({ value: 0.5, description: 'Частично' });

        expect(grade.value).toBe(0.5);
        expect(grade.description).toBe('Частично');
    });

    it('allows a null description', () => {
        expect(new MetricGrade({ value: 0, description: null }).description).toBeNull();
    });

    it('rejects a non-finite value', () => {
        expect(() => new MetricGrade({ value: Number.NaN, description: null })).toThrow(
            ArgumentInvalidError,
        );
        expect(() => new MetricGrade({ value: Infinity, description: null })).toThrow(
            ArgumentInvalidError,
        );
    });
});
