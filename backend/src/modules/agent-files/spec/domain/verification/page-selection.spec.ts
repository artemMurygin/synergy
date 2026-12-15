import { describe, expect, it } from 'vitest';
import { PageSelection } from '../../../domain/verification/page-selection';

describe('PageSelection.pick', () => {
    it('все страницы, если они укладываются в лимит', () => {
        expect(PageSelection.pick(3, [], 12)).toEqual([1, 2, 3]);
    });
    it('первые, последняя и изменённые, без повторов, по возрастанию', () => {
        expect(PageSelection.pick(20, [9, 2, 20, 9], 6)).toEqual([1, 2, 3, 4, 9, 20]);
    });
    it('не больше limit; последняя сохраняется', () => {
        const r = PageSelection.pick(30, [], 5);
        expect(r).toEqual([1, 2, 3, 4, 30]);
    });
    it('изменённые вытесняют хвост первых страниц', () => {
        const r = PageSelection.pick(30, [15, 16], 5);
        expect(r).toHaveLength(5);
        expect(r).toContain(30);
        expect(r).toContain(15);
        expect(r).toContain(16);
        expect(r).toEqual([...r].sort((a, b) => a - b));
    });
    it('игнорирует изменённые вне диапазона', () => {
        expect(PageSelection.pick(3, [0, 7], 12)).toEqual([1, 2, 3]);
    });
    it('пустой документ и нулевой лимит', () => {
        expect(PageSelection.pick(0, [], 5)).toEqual([]);
        expect(PageSelection.pick(5, [], 0)).toEqual([]);
    });
});

describe('PageSelection.changed', () => {
    it('без прошлой проверки изменёнными считаются все страницы', () => {
        expect(PageSelection.changed(['a', 'b'], null)).toEqual([1, 2]);
    });
    it('страницы с изменившимся текстом, новые и сдвинутые', () => {
        expect(PageSelection.changed(['a', 'B', 'c', 'd'], ['a', 'b', 'c'])).toEqual([2, 4]);
    });
    it('без изменений — пусто', () => {
        expect(PageSelection.changed(['a', 'b'], ['a', 'b'])).toEqual([]);
    });
});
