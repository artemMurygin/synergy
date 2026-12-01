import { describe, expect, it } from 'vitest';
import { parseDocuments } from './parse-documents';

describe('parseDocuments', () => {
    it('выделяет подпись и URL', () => {
        expect(
            parseDocuments({ curriculum: 'Предпринимательство: https://drive.google.com/a' }),
        ).toEqual([
            {
                kind: 'curriculum',
                title: 'Учебный план',
                note: 'Предпринимательство',
                url: 'https://drive.google.com/a',
            },
        ]);
    });

    it('собирает многострочную подпись', () => {
        const [doc] = parseDocuments({
            curriculum: 'Менеджмент,\nпрофиль Предпринимательство:\nhttps://x.ru/p',
        });
        expect(doc.note).toBe('Менеджмент, профиль Предпринимательство');
        expect(doc.url).toBe('https://x.ru/p');
    });

    it('несколько URL дают несколько документов', () => {
        const docs = parseDocuments({ curriculum: 'Очно: https://a.ru/1\nЗаочно: http://a.ru/2' });
        expect(docs.map((d) => [d.note, d.url])).toEqual([
            ['Очно', 'https://a.ru/1'],
            ['Заочно', 'http://a.ru/2'],
        ]);
    });

    it('текст без URL отдаётся с url null', () => {
        expect(parseDocuments({ productPresentation: 'Банковское дело' })).toEqual([
            {
                kind: 'product_presentation',
                title: 'Презентация',
                note: 'Банковское дело',
                url: null,
            },
        ]);
    });

    it('не-http схема даёт url null', () => {
        const [doc] = parseDocuments({ curriculum: 'javascript:alert(1)' });
        expect(doc.url).toBeNull();
        const [doc2] = parseDocuments({ curriculum: 'План: ftp://x.ru/f' });
        expect(doc2.url).toBeNull();
        expect(doc2.note).toBe('План');
    });

    it('убирает повтор URL внутри вида, но не между видами', () => {
        const docs = parseDocuments({
            curriculum: 'A: https://x.ru/1\nB: https://x.ru/1',
            productPresentation: 'https://x.ru/1',
        });
        expect(docs.map((d) => d.kind)).toEqual(['curriculum', 'product_presentation']);
    });

    it('документы Квалификации получают пометку', () => {
        const docs = parseDocuments({
            qualificationCurriculum: 'https://x.ru/q',
            qualificationPresentation: 'https://x.ru/p',
        });
        expect(docs.map((d) => d.title)).toEqual([
            'Квалификация: учебный план',
            'Квалификация: презентация',
        ]);
    });

    it('пустые значения не дают документов', () => {
        expect(parseDocuments({ curriculum: null, productPresentation: '  ' })).toEqual([]);
    });

    it('текст после последней ссылки не становится отдельным документом', () => {
        const docs = parseDocuments({
            curriculum: 'Скачать УП: https://cf.synergy.ru/d?a=1&api=v2 Скачать УП',
        });
        expect(docs).toHaveLength(1);
        expect(docs[0].url).toBe('https://cf.synergy.ru/d?a=1&api=v2');
    });
});
