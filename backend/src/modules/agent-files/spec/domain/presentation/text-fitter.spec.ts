import { describe, expect, it } from 'vitest';
import { TextFitter } from '../../../domain/presentation/text-fitter';
import { MonospaceTextMeasure } from '../../support/presentation-doubles';

const fitter = new TextFitter(new MonospaceTextMeasure());

describe('TextFitter.fit', () => {
    it('берёт максимальный размер, если текст помещается', () => {
        const result = fitter.fit({
            paragraphs: ['abc'],
            box: { x: 0, y: 0, w: 2, h: 1 },
            range: { minPt: 10, maxPt: 24 },
        });
        expect(result).toEqual({ fontSizePt: 24 });
    });

    it('переносит по словам и подбирает наибольший подходящий размер', () => {
        // две строки по 6 символов: высота 2 * s/72 * 1,2 <= 0,57 при s <= 17
        const result = fitter.fit({
            paragraphs: ['aaaaaa bbbbbb'],
            box: { x: 0, y: 0, w: 1, h: 0.6 },
            range: { minPt: 8, maxPt: 20 },
        });
        expect(result).toEqual({ fontSizePt: 17 });
    });

    it('слово длиннее строки переносит по символам', () => {
        // одна строка помещается по ширине при s <= 13 (10 символов * 0,5 em <= 0,95 дюйма)
        const result = fitter.fit({
            paragraphs: ['x'.repeat(10)],
            box: { x: 0, y: 0, w: 1, h: 0.3 },
            range: { minPt: 8, maxPt: 20 },
        });
        expect(result).toEqual({ fontSizePt: 13 });
    });

    it('слово длиннее строки при минимальном размере даёт несколько строк, а не ошибку ширины', () => {
        const result = fitter.fit({
            paragraphs: ['x'.repeat(30)],
            box: { x: 0, y: 0, w: 1, h: 2 },
            range: { minPt: 10, maxPt: 10 },
        });
        expect(result).toEqual({ fontSizePt: 10 });
    });

    it('каждый абзац начинается с новой строки', () => {
        const result = fitter.fit({
            paragraphs: ['a', 'b'],
            box: { x: 0, y: 0, w: 2, h: 0.3 },
            range: { minPt: 12, maxPt: 12 },
        });
        expect(result).toEqual({ overflow: true });
    });

    it('оставляет запас 5% по ширине: текст впритык в ширину не считается помещающимся', () => {
        // без запаса 10 символов при 12 pt (0,8333 дюйма) помещаются в 0,85 в одну строку
        const result = fitter.fit({
            paragraphs: ['x'.repeat(10)],
            box: { x: 0, y: 0, w: 0.85, h: 0.22 },
            range: { minPt: 12, maxPt: 12 },
        });
        expect(result).toEqual({ overflow: true });
    });

    it('оставляет запас 5% по высоте', () => {
        // одна строка 12 pt = 0,2 дюйма; в область 0,205 помещается только без запаса
        const result = fitter.fit({
            paragraphs: ['a'],
            box: { x: 0, y: 0, w: 2, h: 0.205 },
            range: { minPt: 12, maxPt: 12 },
        });
        expect(result).toEqual({ overflow: true });
    });

    it('переполнение при минимальном размере возвращает overflow', () => {
        const result = fitter.fit({
            paragraphs: ['слово '.repeat(200)],
            box: { x: 0, y: 0, w: 2, h: 1 },
            range: { minPt: 10, maxPt: 20 },
        });
        expect(result).toEqual({ overflow: true });
    });
});

describe('TextFitter.fitTable', () => {
    it('делит ширину столбцов пропорционально длине содержимого', () => {
        const result = fitter.fitTable({
            header: ['abcd', 'abcdefghijkl'],
            rows: [['abcd', 'abcdefghijkl']],
            box: { x: 0, y: 0, w: 8, h: 4 },
            range: { minPt: 8, maxPt: 14 },
        });
        if ('overflow' in result) throw new Error('таблица должна помещаться');
        expect(result.columnWidths).toHaveLength(2);
        expect(result.columnWidths[0]).toBeCloseTo(2, 5);
        expect(result.columnWidths[1]).toBeCloseTo(6, 5);
        expect(result.fontSizePt).toBe(14);
    });

    it('подбирает общий размер шрифта по высоте таблицы', () => {
        // две строки: 2 * (s/72 * 1,2 + 0,06) <= 0,76 при s <= 19
        const result = fitter.fitTable({
            header: ['abcd', 'abcdefghijkl'],
            rows: [['abcd', 'abcdefghijkl']],
            box: { x: 0, y: 0, w: 8, h: 0.8 },
            range: { minPt: 8, maxPt: 24 },
        });
        if ('overflow' in result) throw new Error('таблица должна помещаться');
        expect(result.fontSizePt).toBe(19);
    });

    it('сумма ширин столбцов равна ширине области', () => {
        const result = fitter.fitTable({
            header: ['a', 'bb', 'ccc'],
            rows: [['1', '22', '333']],
            box: { x: 0, y: 0, w: 9, h: 3 },
            range: { minPt: 8, maxPt: 14 },
        });
        if ('overflow' in result) throw new Error('таблица должна помещаться');
        expect(result.columnWidths.reduce((a, b) => a + b, 0)).toBeCloseTo(9, 5);
    });

    it('переполнение при минимальном размере возвращает overflow', () => {
        const rows = Array.from({ length: 12 }, () => ['слово слово слово', 'слово слово слово']);
        const result = fitter.fitTable({
            header: ['a', 'b'],
            rows,
            box: { x: 0, y: 0, w: 3, h: 1 },
            range: { minPt: 10, maxPt: 14 },
        });
        expect(result).toEqual({ overflow: true });
    });
});
