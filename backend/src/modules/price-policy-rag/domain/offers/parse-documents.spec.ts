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
        expect(doc2.note).toBe('План: ftp://x.ru/f');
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

    it('строка без ссылки после ссылки отдаётся отдельным документом', () => {
        const docs = parseDocuments({
            curriculum: 'Очно: https://a.ru/1\nЗаочно: план в разработке',
        });
        expect(docs.map((d) => [d.note, d.url])).toEqual([
            ['Очно', 'https://a.ru/1'],
            ['Заочно: план в разработке', null],
        ]);
    });

    it('хвост строки со ссылкой не становится подписью следующей ссылки', () => {
        const docs = parseDocuments({
            curriculum: 'Очно: https://a.ru/1 Скачать\nЗаочно: https://a.ru/2',
        });
        expect(docs.map((d) => [d.note, d.url])).toEqual([
            ['Очно', 'https://a.ru/1'],
            ['Заочно', 'https://a.ru/2'],
        ]);
    });

    it('подпись второй ссылки на той же строке сохраняется', () => {
        const docs = parseDocuments({ curriculum: 'Очно: https://a.ru/1 Заочно: https://a.ru/2' });
        expect(docs.map((d) => d.note)).toEqual(['Очно', 'Заочно']);
    });

    it('повтор подписи на следующей строке не становится документом', () => {
        expect(
            parseDocuments({ curriculum: 'Скачать УП: https://a.ru/1\nСкачать УП' }),
        ).toHaveLength(1);
    });

    it.each([
        ['MBA:Менеджмент организации', 'MBA:Менеджмент организации'],
        ['ftp://x.ru/f Запросить у методиста', 'ftp://x.ru/f Запросить у методиста'],
    ])('значение без http/https отдаётся полным текстом: %s', (value, note) => {
        expect(parseDocuments({ curriculum: value })).toEqual([
            { kind: 'curriculum', title: 'Учебный план', note, url: null },
        ]);
    });
});
