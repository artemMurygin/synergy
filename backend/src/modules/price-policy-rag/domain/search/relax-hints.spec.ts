import { describe, expect, it } from 'vitest';
import { shouldIncludeRelaxHints } from './relax-hints';

describe('shouldIncludeRelaxHints', () => {
    it.each([
        [0, true],
        [1, true],
        [2, true],
        [3, false],
        [50, false],
    ])('total=%i -> %s', (total, expected) => {
        expect(shouldIncludeRelaxHints(total)).toBe(expected);
    });
});
