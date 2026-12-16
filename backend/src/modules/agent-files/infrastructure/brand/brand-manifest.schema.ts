import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { BrandCatalog, type BrandCatalogData } from '../../domain/brand/brand-catalog';
import { BrandCatalogInvalidError } from '../../domain/errors';

const text = z.string().trim().min(1, 'ожидается строка');
const positive = z
    .number('ожидается положительное число')
    .positive('ожидается положительное число');
const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'ожидается цвет #RRGGBB');

function nonEmptyRecord<T extends z.ZodType>(value: T): z.ZodType<Record<string, z.output<T>>> {
    return z
        .record(z.string(), value)
        .refine((record) => Object.keys(record).length > 0, 'ожидается непустой объект');
}

const nonEmptyArray = <T extends z.ZodType>(item: T): z.ZodType<z.output<T>[]> =>
    z.array(item).min(1, 'ожидается непустой массив');

const textStyle = z.object({
    font: z.enum(['display', 'body'], 'display или body'),
    sizePt: positive,
    weight: positive,
    lineHeight: positive.optional(),
});

const manifestSchema = z
    .object({
        version: text,
        colors: nonEmptyRecord(hexColor),
        chartSeries: nonEmptyArray(hexColor),
        chartHighlight: hexColor,
        fonts: z.object({
            display: text,
            body: text,
            files: nonEmptyRecord(nonEmptyArray(text)),
        }),
        typeScale: z.object({
            slide: nonEmptyRecord(textStyle),
            document: nonEmptyRecord(textStyle),
            spreadsheet: nonEmptyRecord(textStyle),
            displayMinPt: positive,
        }),
        layout: z.object({
            slide: z.object({ widthIn: positive, heightIn: positive, marginIn: positive }),
            a4: z.object({ widthMm: positive, heightMm: positive, marginMm: positive }),
            gridStepPt: positive,
            radiusPx: nonEmptyRecord(positive),
        }),
        assets: nonEmptyRecord(z.union([positive, text])),
        masters: z.object({ slide: nonEmptyArray(text), a4: nonEmptyArray(text) }),
        tilePalette: nonEmptyArray(z.object({ bg: text, fg: text })),
    })
    .superRefine((brand, ctx) => {
        for (const [index, tile] of brand.tilePalette.entries()) {
            for (const side of ['bg', 'fg'] as const) {
                if (!Object.hasOwn(brand.colors, tile[side])) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['tilePalette', index, side],
                        message: `неизвестный цвет ${tile[side]}`,
                    });
                }
            }
        }
    });

function formatPath(path: readonly PropertyKey[]): string {
    return path.reduce<string>((out, key) => {
        if (typeof key === 'number') return `${out}[${String(key)}]`;
        const name = String(key);
        return out === '' ? name : `${out}.${name}`;
    }, '');
}

/** Проверяет содержимое `brand.json` схемой и переводит пути `assets` в абсолютные от `root`. */
export function parseBrandManifest(root: string, raw: unknown): BrandCatalog {
    const parsed = manifestSchema.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = formatPath(issue.path) || 'brand';
        throw new BrandCatalogInvalidError(`brand.json: поле ${path} — ${issue.message}`);
    }
    const manifest = parsed.data;
    const assets: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(manifest.assets)) {
        assets[name] = typeof value === 'string' && !isAbsolute(value) ? join(root, value) : value;
    }
    const data: BrandCatalogData = { ...manifest, assets };
    return BrandCatalog.of(data);
}
