import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { ProcessText, MAX_PROCESS_TEXT_LENGTH } from './process-text';

describe('ProcessText', () => {
    it('trims surrounding whitespace', () => {
        expect(ProcessText.of('  текст \n').value).toBe('текст');
    });

    it('rejects empty and blank strings', () => {
        expect(() => ProcessText.of('')).toThrow(ArgumentInvalidError);
        expect(() => ProcessText.of('   \n\t')).toThrow(ArgumentInvalidError);
    });

    it('accepts exactly the limit and rejects limit + 1 (after trimming)', () => {
        expect(ProcessText.of(` ${'a'.repeat(MAX_PROCESS_TEXT_LENGTH)} `).value).toHaveLength(
            MAX_PROCESS_TEXT_LENGTH,
        );
        expect(() => ProcessText.of('a'.repeat(MAX_PROCESS_TEXT_LENGTH + 1))).toThrow(
            ArgumentInvalidError,
        );
    });

    it('exports the limit', () => {
        expect(MAX_PROCESS_TEXT_LENGTH).toBe(10000);
    });
});
