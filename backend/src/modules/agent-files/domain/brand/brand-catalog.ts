import { isAbsolute, join } from 'node:path';
import { BrandCatalogInvalidError } from '../errors';

type Json = Record<string, unknown>;

export interface TextStyle {
    readonly font: 'display' | 'body';
    readonly sizePt: number;
    readonly weight: number;
    readonly lineHeight?: number;
}

export interface TilePaletteEntry {
    readonly bg: string;
    readonly fg: string;
}

export interface BrandCatalogData {
    readonly version: string;
    readonly colors: Readonly<Record<string, string>>;
    readonly chartSeries: readonly string[];
    readonly chartHighlight: string;
    readonly fonts: {
        readonly display: string;
        readonly body: string;
        readonly files: Readonly<Record<string, readonly string[]>>;
    };
    readonly typeScale: {
        readonly slide: Readonly<Record<string, TextStyle>>;
        readonly document: Readonly<Record<string, TextStyle>>;
        readonly spreadsheet: Readonly<Record<string, TextStyle>>;
        readonly displayMinPt: number;
    };
    readonly layout: Json;
    /** Пути ресурсов абсолютные; остальные значения (например `logoAspect`) как в `brand.json`. */
    readonly assets: Readonly<Record<string, string | number>>;
    readonly masters: { readonly slide: readonly string[]; readonly a4: readonly string[] };
    readonly tilePalette: readonly TilePaletteEntry[];
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

function fail(path: string, expected: string): never {
    throw new BrandCatalogInvalidError(`brand.json: поле ${path} — ${expected}`);
}

function obj(value: unknown, path: string): Json {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return fail(path, 'ожидается объект');
    }
    return value as Json;
}

function str(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.trim() === '') return fail(path, 'ожидается строка');
    return value;
}

function num(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return fail(path, 'ожидается положительное число');
    }
    return value;
}

function hex(value: unknown, path: string): string {
    const v = str(value, path);
    if (!HEX.test(v)) return fail(path, 'ожидается цвет #RRGGBB');
    return v;
}

function arr(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value) || value.length === 0) return fail(path, 'ожидается непустой массив');
    return value as unknown[];
}

function strings(value: unknown, path: string): string[] {
    return arr(value, path).map((v, i) => str(v, `${path}[${String(i)}]`));
}

function textStyles(value: unknown, path: string): Record<string, TextStyle> {
    const out: Record<string, TextStyle> = {};
    const entries = Object.entries(obj(value, path));
    if (entries.length === 0) return fail(path, 'ожидается непустой объект');
    for (const [name, raw] of entries) {
        const p = `${path}.${name}`;
        const o = obj(raw, p);
        const font = o.font;
        if (font !== 'display' && font !== 'body') return fail(`${p}.font`, 'display или body');
        out[name] = {
            font,
            sizePt: num(o.sizePt, `${p}.sizePt`),
            weight: num(o.weight, `${p}.weight`),
            ...(o.lineHeight === undefined
                ? {}
                : { lineHeight: num(o.lineHeight, `${p}.lineHeight`) }),
        };
    }
    return out;
}

/** Каталог бренда: проверенное содержимое `brand.json` с абсолютными путями ресурсов. */
export class BrandCatalog {
    private constructor(private readonly data: BrandCatalogData) {
        Object.freeze(this);
    }

    /** Проверяет схему `raw` и переводит пути `assets` в абсолютные от `root`. */
    static of(root: string, raw: unknown): BrandCatalog {
        const r = obj(raw, 'brand');
        const colors: Record<string, string> = {};
        const rawColors = Object.entries(obj(r.colors, 'colors'));
        if (rawColors.length === 0) fail('colors', 'ожидается непустой объект');
        for (const [name, v] of rawColors) colors[name] = hex(v, `colors.${name}`);

        const fonts = obj(r.fonts, 'fonts');
        const files: Record<string, string[]> = {};
        const rawFiles = Object.entries(obj(fonts.files, 'fonts.files'));
        if (rawFiles.length === 0) fail('fonts.files', 'ожидается непустой объект');
        for (const [family, list] of rawFiles) {
            files[family] = strings(list, `fonts.files.${family}`);
        }

        const scale = obj(r.typeScale, 'typeScale');
        const layout = obj(r.layout, 'layout');
        for (const key of ['slide', 'a4', 'radiusPx']) obj(layout[key], `layout.${key}`);
        num(layout.gridStepPt, 'layout.gridStepPt');

        const assets: Record<string, string | number> = {};
        const rawAssets = Object.entries(obj(r.assets, 'assets'));
        if (rawAssets.length === 0) fail('assets', 'ожидается непустой объект');
        for (const [name, v] of rawAssets) {
            if (typeof v === 'number') assets[name] = num(v, `assets.${name}`);
            else {
                const rel = str(v, `assets.${name}`);
                assets[name] = isAbsolute(rel) ? rel : join(root, rel);
            }
        }

        const masters = obj(r.masters, 'masters');
        const tilePalette = arr(r.tilePalette, 'tilePalette').map((t, i) => {
            const o = obj(t, `tilePalette[${String(i)}]`);
            return {
                bg: str(o.bg, `tilePalette[${String(i)}].bg`),
                fg: str(o.fg, `tilePalette[${String(i)}].fg`),
            };
        });
        for (const [i, t] of tilePalette.entries()) {
            for (const side of ['bg', 'fg'] as const) {
                if (!(t[side] in colors)) {
                    fail(`tilePalette[${String(i)}].${side}`, `неизвестный цвет ${t[side]}`);
                }
            }
        }

        return new BrandCatalog({
            version: str(r.version, 'version'),
            colors,
            chartSeries: arr(r.chartSeries, 'chartSeries').map((c, i) =>
                hex(c, `chartSeries[${String(i)}]`),
            ),
            chartHighlight: hex(r.chartHighlight, 'chartHighlight'),
            fonts: {
                display: str(fonts.display, 'fonts.display'),
                body: str(fonts.body, 'fonts.body'),
                files,
            },
            typeScale: {
                slide: textStyles(scale.slide, 'typeScale.slide'),
                document: textStyles(scale.document, 'typeScale.document'),
                spreadsheet: textStyles(scale.spreadsheet, 'typeScale.spreadsheet'),
                displayMinPt: num(scale.displayMinPt, 'typeScale.displayMinPt'),
            },
            layout,
            assets,
            masters: {
                slide: strings(masters.slide, 'masters.slide'),
                a4: strings(masters.a4, 'masters.a4'),
            },
            tilePalette,
        });
    }

    get version(): string {
        return this.data.version;
    }
    get colors(): BrandCatalogData['colors'] {
        return this.data.colors;
    }
    get chartSeries(): BrandCatalogData['chartSeries'] {
        return this.data.chartSeries;
    }
    get chartHighlight(): string {
        return this.data.chartHighlight;
    }
    get fonts(): BrandCatalogData['fonts'] {
        return this.data.fonts;
    }
    get typeScale(): BrandCatalogData['typeScale'] {
        return this.data.typeScale;
    }
    get layout(): BrandCatalogData['layout'] {
        return this.data.layout;
    }
    get assets(): BrandCatalogData['assets'] {
        return this.data.assets;
    }
    get masters(): BrandCatalogData['masters'] {
        return this.data.masters;
    }
    get tilePalette(): BrandCatalogData['tilePalette'] {
        return this.data.tilePalette;
    }
}
