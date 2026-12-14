import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError } from '../../../domain/errors';
import { TextReplacement } from '../../../domain/google/text-replacement';

describe('TextReplacement', () => {
    it('создаётся, matchCase по умолчанию false', () => {
        expect(TextReplacement.of({ find: '{{name}}', replace: 'Иван' })).toEqual({
            find: '{{name}}',
            replace: 'Иван',
            matchCase: false,
        });
    });

    it('допускает пустую замену', () => {
        expect(TextReplacement.of({ find: 'x', replace: '', matchCase: true }).replace).toBe('');
    });

    it('find 1..500 символов', () => {
        expect(() => TextReplacement.of({ find: 'a'.repeat(500), replace: '' })).not.toThrow();
        expect(() => TextReplacement.of({ find: '', replace: '' })).toThrow(InvalidRemoteSpecError);
        expect(() => TextReplacement.of({ find: 'a'.repeat(501), replace: '' })).toThrow(
            InvalidRemoteSpecError,
        );
    });
});
