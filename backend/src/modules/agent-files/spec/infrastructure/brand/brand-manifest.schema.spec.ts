import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBrandManifest } from '../../../infrastructure/brand/brand-manifest.schema';
import { BrandCatalogInvalidError } from '../../../domain/errors';

const ROOT = join(process.cwd(), 'brand');
type Obj = Record<string, unknown>;
const raw = (): Obj => JSON.parse(readFileSync(join(ROOT, 'brand.json'), 'utf8')) as Obj;

/** Заменяет (или удаляет при `undefined`) значение по пути вида `typeScale.slide.title.sizePt`. */
function change(brand: Obj, path: string, value: unknown): void {
    const keys = path.split('.');
    const last = keys.pop() ?? path;
    let node = brand;
    for (const key of keys) node = node[key] as Obj;
    if (value === undefined) Reflect.deleteProperty(node, last);
    else node[last] = value;
}

describe('parseBrandManifest', () => {
    it('accepts the real brand.json and exposes its sections', () => {
        const catalog = parseBrandManifest(ROOT, raw());

        expect(catalog.colors.brandRed).toBe('#ED131C');
        expect(catalog.chartSeries).toHaveLength(6);
        expect(catalog.fonts.files.Onest).toContain('Onest-Bold.ttf');
        expect(catalog.masters.a4).toEqual(['A4_COVER', 'A4_PAGE']);
        expect(catalog.tilePalette[0]).toEqual({ bg: 'brandRed', fg: 'surface' });
    });

    it('resolves asset paths against root and keeps numeric values', () => {
        const catalog = parseBrandManifest('/srv/brand', raw());

        expect(catalog.assets.logo).toBe('/srv/brand/assets/logo.png');
        expect(catalog.assets.logoAspect).toBe(8.015);
    });

    it.each([
        ['colors', 'colors', undefined, 'colors'],
        ['bad color', 'colors.ink', 'black', 'colors.ink'],
        ['chartSeries', 'chartSeries', [], 'chartSeries'],
        ['font files', 'fonts.files', undefined, 'fonts.files'],
        ['type size', 'typeScale.slide.title.sizePt', 'x', 'typeScale.slide.title.sizePt'],
        ['layout', 'layout.a4', undefined, 'layout.a4'],
        ['layout field', 'layout.slide', {}, 'layout.slide.widthIn'],
        ['assets', 'assets.logo', '', 'assets.logo'],
        ['masters', 'masters.slide', undefined, 'masters.slide'],
        ['tile color', 'tilePalette', [{ bg: 'nope', fg: 'ink' }], 'tilePalette[0].bg'],
    ])('rejects invalid %s with the field path', (_name, at, value, path) => {
        const brand = raw();
        change(brand, at, value);

        expect(() => parseBrandManifest(ROOT, brand)).toThrow(BrandCatalogInvalidError);
        expect(() => parseBrandManifest(ROOT, brand)).toThrow(path);
    });

    it('rejects a non-object document', () => {
        expect(() => parseBrandManifest(ROOT, null)).toThrow(BrandCatalogInvalidError);
    });
});
