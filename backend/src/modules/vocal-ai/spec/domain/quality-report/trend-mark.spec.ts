import { describe, expect, it } from 'vitest';
import { TrendMark } from '../../../domain/quality-report/trend-mark';

describe('TrendMark.fromDelta', () => {
    it.each([
        [4, 'stable'],
        [-3, 'stable'],
        [0, 'stable'],
        [-6, 'down'],
        [5, 'up'],
        [-5, 'down'],
    ])('delta %i -> %s при границе 5', (delta, expected) => {
        expect(TrendMark.fromDelta(delta, 5)).toBe(expected);
    });

    it('значки', () => {
        expect(TrendMark.icon('up')).toBe('🟢');
        expect(TrendMark.icon('stable')).toBe('⚪');
        expect(TrendMark.icon('down')).toBe('🔴');
    });
});
