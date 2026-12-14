import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError } from '../../../domain/errors';
import { DocHtml } from '../../../domain/google/doc-html';

describe('DocHtml', () => {
    it('принимает обычный HTML', () => {
        expect(DocHtml.of('<h1>Привет</h1>').value).toBe('<h1>Привет</h1>');
    });

    it('отклоняет пустой', () => {
        expect(() => DocHtml.of('')).toThrow(InvalidRemoteSpecError);
        expect(() => DocHtml.of('  \n')).toThrow(InvalidRemoteSpecError);
    });

    it('ограничивает размер 1 МБ', () => {
        expect(() => DocHtml.of('a'.repeat(1024 * 1024))).not.toThrow();
        expect(() => DocHtml.of('a'.repeat(1024 * 1024 + 1))).toThrow(InvalidRemoteSpecError);
    });

    it('размер считается в байтах UTF-8', () => {
        expect(() => DocHtml.of('я'.repeat(600_000))).toThrow(InvalidRemoteSpecError);
    });

    it('img только с data: URI', () => {
        expect(() => DocHtml.of('<img src="data:image/png;base64,AAAA">')).not.toThrow();
        expect(() => DocHtml.of("<IMG alt='x' src='data:image/png;base64,AA'/>")).not.toThrow();
        expect(() => DocHtml.of('<img src="https://x.test/a.png">')).toThrow(
            InvalidRemoteSpecError,
        );
        expect(() => DocHtml.of('<img src="//x.test/a.png">')).toThrow(InvalidRemoteSpecError);
        expect(() => DocHtml.of('<img alt="нет src">')).toThrow(InvalidRemoteSpecError);
    });
});
