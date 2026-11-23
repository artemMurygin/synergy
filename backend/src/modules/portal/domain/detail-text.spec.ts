import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { DetailText, MAX_DETAIL_TEXT_LENGTH } from './detail-text';

describe('DetailText', () => {
    it('trims surrounding whitespace', () => {
        expect(DetailText.of('  текст \n').value).toBe('текст');
    });

    it('rejects empty and blank strings', () => {
        expect(() => DetailText.of('')).toThrow(ArgumentInvalidError);
        expect(() => DetailText.of('   \n\t')).toThrow(ArgumentInvalidError);
    });

    it('accepts exactly the limit and rejects limit + 1 (after trimming)', () => {
        expect(DetailText.of(` ${'a'.repeat(MAX_DETAIL_TEXT_LENGTH)} `).value).toHaveLength(
            MAX_DETAIL_TEXT_LENGTH,
        );
        expect(() => DetailText.of('a'.repeat(MAX_DETAIL_TEXT_LENGTH + 1))).toThrow(
            ArgumentInvalidError,
        );
    });

    it('exports the limit', () => {
        expect(MAX_DETAIL_TEXT_LENGTH).toBe(2000);
    });
});
