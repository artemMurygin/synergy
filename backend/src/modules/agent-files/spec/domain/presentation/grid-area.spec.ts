import { describe, expect, it } from 'vitest';
import { PresentationLayoutError } from '../../../domain/errors';
import { DEFAULT_SLIDE_GEOMETRY, GridArea } from '../../../domain/presentation/grid-area';

describe('GridArea.of', () => {
    it('принимает область внутри сетки 12x6', () => {
        const a = GridArea.of({ col: 1, row: 1, colSpan: 12, rowSpan: 6 });
        expect(a.col).toBe(1);
        expect(a.colSpan).toBe(12);
    });
    it.each([
        { col: 0, row: 1, colSpan: 1, rowSpan: 1 },
        { col: 1, row: 0, colSpan: 1, rowSpan: 1 },
        { col: 1, row: 1, colSpan: 0, rowSpan: 1 },
        { col: 1.5, row: 1, colSpan: 1, rowSpan: 1 },
        { col: 12, row: 1, colSpan: 2, rowSpan: 1 },
        { col: 1, row: 6, colSpan: 1, rowSpan: 2 },
    ])('выход за сетку или неверные числа отклоняются: %j', (raw) => {
        expect(() => GridArea.of(raw)).toThrow(PresentationLayoutError);
    });
    it('сообщение называет границы сетки', () => {
        expect(() => GridArea.of({ col: 12, row: 1, colSpan: 2, rowSpan: 1 })).toThrow(/12/);
    });
});

describe('GridArea.intersects', () => {
    const a = GridArea.of({ col: 1, row: 1, colSpan: 6, rowSpan: 3 });
    it('пересекающиеся области', () => {
        expect(a.intersects(GridArea.of({ col: 6, row: 3, colSpan: 3, rowSpan: 2 }))).toBe(true);
    });
    it('соседние области не пересекаются', () => {
        expect(a.intersects(GridArea.of({ col: 7, row: 1, colSpan: 6, rowSpan: 3 }))).toBe(false);
        expect(a.intersects(GridArea.of({ col: 1, row: 4, colSpan: 6, rowSpan: 3 }))).toBe(false);
    });
    it('симметрично', () => {
        const b = GridArea.of({ col: 2, row: 2, colSpan: 1, rowSpan: 1 });
        expect(b.intersects(a)).toBe(true);
    });
});

describe('GridArea.toBox', () => {
    const g = DEFAULT_SLIDE_GEOMETRY;
    it('слайд 13,333 x 7,5', () => {
        expect(g.width).toBeCloseTo(13.333, 3);
        expect(g.height).toBe(7.5);
    });
    it('вся сетка занимает слайд за вычетом полей', () => {
        const box = GridArea.of({ col: 1, row: 1, colSpan: 12, rowSpan: 6 }).toBox(g);
        expect(box.x).toBeCloseTo(g.margin, 6);
        expect(box.y).toBeCloseTo(g.margin, 6);
        expect(box.w).toBeCloseTo(g.width - 2 * g.margin, 6);
        expect(box.h).toBeCloseTo(g.height - 2 * g.margin, 6);
    });
    it('соседние ячейки разделены промежутком', () => {
        const left = GridArea.of({ col: 1, row: 1, colSpan: 6, rowSpan: 1 }).toBox(g);
        const right = GridArea.of({ col: 7, row: 1, colSpan: 6, rowSpan: 1 }).toBox(g);
        expect(right.x - (left.x + left.w)).toBeCloseTo(g.gap, 6);
    });
});
