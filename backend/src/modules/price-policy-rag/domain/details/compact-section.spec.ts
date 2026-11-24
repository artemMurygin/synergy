import { describe, expect, it } from 'vitest';
import { compactSection } from './compact-section';

describe('compactSection', () => {
    it('убирает null, пустые и пробельные строки из объекта', () => {
        expect(compactSection({ a: 'x', b: null, c: '', d: '   ' })).toEqual({ a: 'x' });
    });

    it('рекурсивно чистит вложенные объекты и списки', () => {
        expect(
            compactSection([
                { a: 'x', b: { c: null, d: ' ' } },
                { a: null },
                '',
                { p: { first_year: { standard: 10 } } },
            ]),
        ).toEqual([{ a: 'x' }, { p: { first_year: { standard: 10 } } }]);
    });

    it('полностью пустое значение - undefined', () => {
        expect(compactSection(null)).toBeUndefined();
        expect(compactSection('  ')).toBeUndefined();
        expect(compactSection({ a: null, b: '' })).toBeUndefined();
        expect(compactSection([])).toBeUndefined();
        expect(compactSection([null, { a: ' ' }])).toBeUndefined();
    });

    it('0 и false остаются данными', () => {
        expect(compactSection({ a: 0, b: false, c: null })).toEqual({ a: 0, b: false });
        expect(compactSection(0)).toBe(0);
        expect(compactSection(false)).toBe(false);
    });

    it('непустая строка возвращается как есть', () => {
        expect(compactSection('текст')).toBe('текст');
    });
});
