import { createRequire } from 'node:module';
import { isAbsolute, join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Модуль лежит в brand/lib и подключается скриптам через NODE_PATH.
const libDir = join(process.cwd(), 'brand', 'lib');
const requireFromLib = createRequire(join(libDir, 'x.js'));

interface Token {
    bg: string;
    fg: string;
}
interface Brand {
    colors: Record<string, string>;
    fonts: Record<string, string>;
    type: { slide: { title: { sizePt: number } } };
    layout: { slide: { widthIn: number } };
    chartSeries: string[];
    assets: Record<string, string>;
    hex(token: string): string;
    argb(token: string): string;
    tileColors(index: number): Token;
    fontFace(role: string, weight: number): { fontFace: string; bold: boolean };
}

function loadBrand(): Brand {
    return requireFromLib(join(libDir, 'synergy-brand')) as Brand;
}
const brand = loadBrand();

describe('synergy-brand', () => {
    it('отдаёт замороженные значения бренда', () => {
        expect(brand.colors.brandRed).toBe('#ED131C');
        expect(brand.fonts.display).toBe('Onest');
        expect(brand.type.slide.title.sizePt).toBe(32);
        expect(brand.layout.slide.widthIn).toBe(13.333);
        expect(brand.chartSeries).toHaveLength(6);
        for (const v of [
            brand.colors,
            brand.fonts,
            brand.type,
            brand.type.slide,
            brand.layout,
            brand.chartSeries,
            brand.assets,
        ]) {
            expect(Object.isFrozen(v)).toBe(true);
        }
    });

    it('assets — абсолютные пути', () => {
        expect(isAbsolute(brand.assets.logo)).toBe(true);
        expect(brand.assets.logo.endsWith(join('brand', 'assets', 'logo.png'))).toBe(true);
    });

    it('hex и argb', () => {
        expect(brand.hex('brandRed')).toBe('ED131C');
        expect(brand.argb('brandRed')).toBe('FFED131C');
    });

    it('неизвестный токен — ошибка с перечнем', () => {
        expect(() => brand.hex('nope')).toThrow(/nope.*brandRed/s);
        expect(() => brand.argb('nope')).toThrow(/brandRed/);
    });

    it('tileColors идёт по кругу', () => {
        expect(brand.tileColors(0)).toEqual({ bg: 'ED131C', fg: 'FFFFFF' });
        expect(brand.tileColors(1)).toEqual({ bg: '1C1C1C', fg: 'FFFFFF' });
        expect(brand.tileColors(6)).toEqual(brand.tileColors(0));
    });

    it('fontFace: запасной вариант через bold', () => {
        expect(brand.fontFace('display', 400)).toEqual({ fontFace: 'Onest', bold: false });
        expect(brand.fontFace('display', 500)).toEqual({ fontFace: 'Onest', bold: false });
        expect(brand.fontFace('body', 600)).toEqual({ fontFace: 'Raleway', bold: true });
        expect(brand.fontFace('body', 700)).toEqual({ fontFace: 'Raleway', bold: true });
    });

    it('fontFace: неверная роль или вес — ошибка', () => {
        expect(() => brand.fontFace('x', 400)).toThrow();
        expect(() => brand.fontFace('body', 300)).toThrow();
    });
});
