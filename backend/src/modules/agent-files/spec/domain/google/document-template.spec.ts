import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError, UnknownTemplateError } from '../../../domain/errors';
import { DocumentTemplate, TemplateCatalog } from '../../../domain/google/document-template';

const tpl = (over: Partial<Parameters<typeof DocumentTemplate.of>[0]> = {}): DocumentTemplate =>
    DocumentTemplate.of({
        key: 'letter-1',
        kind: 'document',
        fileId: 'abc',
        title: 'Письмо',
        purpose: 'Официальное письмо',
        ...over,
    });

describe('DocumentTemplate', () => {
    it('создаётся из корректных данных', () => {
        expect(tpl().key).toBe('letter-1');
    });

    it.each(['', 'Letter', 'a_b', 'a b', 'письмо'])('отклоняет key %j', (key) => {
        expect(() => tpl({ key })).toThrow(InvalidRemoteSpecError);
    });

    it('отклоняет пустые title и purpose', () => {
        expect(() => tpl({ title: '  ' })).toThrow(InvalidRemoteSpecError);
        expect(() => tpl({ purpose: '' })).toThrow(InvalidRemoteSpecError);
    });
});

describe('TemplateCatalog', () => {
    const catalog = TemplateCatalog.of([
        tpl(),
        tpl({ key: 'deck', kind: 'presentation' }),
        tpl({ key: 'deck-2', kind: 'presentation' }),
    ]);

    it('отклоняет повтор key', () => {
        expect(() => TemplateCatalog.of([tpl(), tpl()])).toThrow(InvalidRemoteSpecError);
    });

    it('find возвращает шаблон нужного вида', () => {
        expect(catalog.find('deck', 'presentation').key).toBe('deck');
    });

    it('find бросает при отсутствии или несовпадении вида', () => {
        expect(() => catalog.find('nope', 'document')).toThrow(UnknownTemplateError);
        expect(() => catalog.find('deck', 'document')).toThrow(UnknownTemplateError);
    });

    it('list фильтрует по виду', () => {
        expect(catalog.list()).toHaveLength(3);
        expect(catalog.list('presentation').map((t) => t.key)).toEqual(['deck', 'deck-2']);
        expect(catalog.list('spreadsheet')).toEqual([]);
    });
});
