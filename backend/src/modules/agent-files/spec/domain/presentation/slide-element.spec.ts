import { describe, expect, it } from 'vitest';
import { PresentationLayoutError } from '../../../domain/errors';
import { SlideElement } from '../../../domain/presentation/slide-element';

describe('SlideElement.of', () => {
    it('heading и text', () => {
        expect(SlideElement.of({ kind: 'heading', text: 'Итоги' }).kind).toBe('heading');
        const t = SlideElement.of({ kind: 'text', paragraphs: ['a', 'b'] });
        expect(t.kind === 'text' && t.paragraphs).toEqual(['a', 'b']);
    });
    it('area превращается в GridArea', () => {
        const e = SlideElement.of({
            kind: 'heading',
            text: 'x',
            area: { col: 1, row: 1, colSpan: 12, rowSpan: 1 },
        });
        expect(e.area?.intersects(e.area)).toBe(true);
    });
    it('area вне сетки отклоняется', () => {
        expect(() =>
            SlideElement.of({
                kind: 'heading',
                text: 'x',
                area: { col: 13, row: 1, colSpan: 1, rowSpan: 1 },
            }),
        ).toThrow(PresentationLayoutError);
    });
    it('пустой и слишком длинный текст отклоняются', () => {
        expect(() => SlideElement.of({ kind: 'heading', text: '  ' })).toThrow(
            PresentationLayoutError,
        );
        expect(() => SlideElement.of({ kind: 'heading', text: 'я'.repeat(500) })).toThrow(/длин/);
        expect(() => SlideElement.of({ kind: 'text', paragraphs: [] })).toThrow(
            PresentationLayoutError,
        );
    });
    it('list: ordered по умолчанию false', () => {
        const l = SlideElement.of({ kind: 'list', items: ['a'] });
        expect(l.kind === 'list' && l.ordered).toBe(false);
        expect(() => SlideElement.of({ kind: 'list', items: [] })).toThrow(PresentationLayoutError);
    });

    describe('table', () => {
        it('корректная таблица', () => {
            const t = SlideElement.of({ kind: 'table', header: ['a', 'b'], rows: [['1', '2']] });
            expect(t.kind).toBe('table');
        });
        it('строки разной ширины', () => {
            expect(() =>
                SlideElement.of({ kind: 'table', header: ['a', 'b'], rows: [['1']] }),
            ).toThrow(/ширин/);
        });
        it('больше 12 строк и больше 8 столбцов', () => {
            const rows = Array.from({ length: 13 }, () => ['1']);
            expect(() => SlideElement.of({ kind: 'table', header: ['a'], rows })).toThrow(/12/);
            const wide = Array.from({ length: 9 }, () => 'c');
            expect(() => SlideElement.of({ kind: 'table', header: wide, rows: [wide] })).toThrow(
                /8/,
            );
        });
    });

    describe('chart', () => {
        const base = { kind: 'chart', categories: ['Q1', 'Q2'] } as const;
        it('корректная диаграмма', () => {
            const c = SlideElement.of({
                ...base,
                type: 'bar',
                series: [{ name: 'S', values: [1, 2] }],
            });
            expect(c.kind).toBe('chart');
        });
        it('длина ряда не совпадает с категориями', () => {
            expect(() =>
                SlideElement.of({ ...base, type: 'line', series: [{ name: 'S', values: [1] }] }),
            ).toThrow(/категори/);
        });
        it('pie допускает один ряд', () => {
            expect(() =>
                SlideElement.of({
                    ...base,
                    type: 'pie',
                    series: [
                        { name: 'A', values: [1, 2] },
                        { name: 'B', values: [1, 2] },
                    ],
                }),
            ).toThrow(/pie/);
        });
        it('нет рядов и нечисловое значение', () => {
            expect(() => SlideElement.of({ ...base, type: 'bar', series: [] })).toThrow(
                PresentationLayoutError,
            );
            expect(() =>
                SlideElement.of({
                    ...base,
                    type: 'bar',
                    series: [{ name: 'S', values: [1, Number.NaN] }],
                }),
            ).toThrow(PresentationLayoutError);
        });
    });

    it('metric', () => {
        expect(SlideElement.of({ kind: 'metric', value: '42%', label: 'Рост' }).kind).toBe(
            'metric',
        );
        expect(() => SlideElement.of({ kind: 'metric', value: '', label: 'x' })).toThrow(
            PresentationLayoutError,
        );
    });

    describe('image', () => {
        it('имя проходит через WorkspaceFileName', () => {
            const i = SlideElement.of({ kind: 'image', fileName: ' logo.png ', caption: 'Лого' });
            expect(i.kind === 'image' && i.fileName.value).toBe('logo.png');
        });
        it('путь вне рабочей папки отклоняется', () => {
            expect(() => SlideElement.of({ kind: 'image', fileName: '../a.png' })).toThrow(/путь/);
        });
    });
});
