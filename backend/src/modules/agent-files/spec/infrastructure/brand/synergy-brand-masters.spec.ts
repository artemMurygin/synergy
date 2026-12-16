import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { describe, expect, it } from 'vitest';

// Настоящий pptxgenjs: презентация собирается в буфер и разбирается как OOXML.
const libDir = join(process.cwd(), 'brand', 'lib');
const requireFromLib = createRequire(join(libDir, 'x.js'));

interface Area {
    x: number;
    y: number;
    w: number;
    h: number;
}
interface Brand {
    masters: Record<string, string>;
    setupPresentation(pres: PptxGenJS, format: 'slide' | 'a4'): PptxGenJS;
    masterArea(name: string): Area;
}
const brand = requireFromLib(join(libDir, 'synergy-brand')) as Brand;
const brandJson = requireFromLib(join(process.cwd(), 'brand', 'brand.json')) as {
    masters: { slide: string[]; a4: string[] };
};

const SLIDE_NAMES = brandJson.masters.slide;
const A4_NAMES = brandJson.masters.a4;

interface LayoutInfo {
    name: string;
    placeholders: string[];
    images: string[];
}

function must<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) throw new Error('unexpected empty value');
    return value;
}

async function layoutsOf(
    pres: PptxGenJS,
): Promise<{ layouts: Map<string, LayoutInfo>; zip: JSZip }> {
    const buffer = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const zip = await JSZip.loadAsync(buffer);
    const layouts = new Map<string, LayoutInfo>();
    const internal = pres as unknown as {
        slideLayouts: {
            _name: string;
            _slideObjects: { _type: string; options: { placeholder?: string } }[];
        }[];
    };
    for (const file of Object.keys(zip.files).filter((f) =>
        /ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f),
    )) {
        const xml = await must(zip.file(file)).async('string');
        const name = must(/<p:cSld name="([^"]*)"/.exec(xml))[1];
        const images = [...xml.matchAll(/<p:cNvPr[^>]*descr="([^"]+)"/g)].map((m) =>
            basename(m[1]),
        );
        const layout = internal.slideLayouts.find((l) => l._name === name);
        const placeholders = (layout?._slideObjects ?? [])
            .filter((o) => o._type === 'placeholder')
            .map((o) => must(o.options.placeholder));
        layouts.set(name, { name, placeholders, images });
    }
    return { layouts, zip };
}

async function build(
    format: 'slide' | 'a4',
): Promise<{ pres: PptxGenJS; layouts: Map<string, LayoutInfo>; zip: JSZip }> {
    const pres = new PptxGenJS();
    brand.setupPresentation(pres, format);
    return { pres, ...(await layoutsOf(pres)) };
}

describe('synergy-brand: setupPresentation и список мастеров', () => {
    it('masters содержит 13 имён из brand.json', () => {
        expect(Object.keys(brand.masters).sort()).toEqual([...SLIDE_NAMES, ...A4_NAMES].sort());
        expect(Object.keys(brand.masters)).toHaveLength(13);
        for (const name of Object.keys(brand.masters)) expect(brand.masters[name]).toBe(name);
    });

    it('slide: 16:9, шрифты темы и только 11 своих мастеров', async () => {
        const { pres, layouts, zip } = await build('slide');
        const presentation = await must(zip.file('ppt/presentation.xml')).async('string');
        const cx = Number(must(/<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(presentation))[1]);
        const cy = Number(must(/<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(presentation))[2]);
        expect(cx / 914400).toBeCloseTo(13.333, 2);
        expect(cy / 914400).toBeCloseTo(7.5, 2);
        const names = [...layouts.keys()].filter((n) => n !== 'DEFAULT');
        expect(names.sort()).toEqual([...SLIDE_NAMES].sort());
        expect(pres).toBeDefined();
        const theme = await must(zip.file('ppt/theme/theme1.xml')).async('string');
        expect(theme).toMatch(/<a:majorFont>\s*<a:latin typeface="Onest"/);
        expect(theme).toMatch(/<a:minorFont>\s*<a:latin typeface="Raleway"/);
    });

    it('a4: лист 8,27 x 11,69 in и только 2 своих мастера', async () => {
        const { layouts, zip } = await build('a4');
        const presentation = await must(zip.file('ppt/presentation.xml')).async('string');
        const m = must(/<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(presentation));
        expect(Number(m[1]) / 914400).toBeCloseTo(8.27, 2);
        expect(Number(m[2]) / 914400).toBeCloseTo(11.69, 2);
        expect([...layouts.keys()].filter((n) => n !== 'DEFAULT').sort()).toEqual(
            [...A4_NAMES].sort(),
        );
    });

    it('addSlide с мастером чужого формата — ошибка с перечнем доступных', () => {
        const slide = new PptxGenJS();
        brand.setupPresentation(slide, 'slide');
        expect(() => slide.addSlide({ masterName: 'A4_PAGE' })).toThrow(
            /A4_PAGE.*Доступны: TITLE, SECTION/,
        );
        const a4 = new PptxGenJS();
        brand.setupPresentation(a4, 'a4');
        expect(() => a4.addSlide({ masterName: 'TITLE' })).toThrow(/Доступны: A4_COVER, A4_PAGE/);
        expect(() => a4.addSlide({ masterName: 'A4_PAGE' })).not.toThrow();
    });

    it('неизвестный формат — ошибка', () => {
        expect(() => brand.setupPresentation(new PptxGenJS(), 'letter' as 'slide')).toThrow(
            /slide, a4/,
        );
    });
});

describe('synergy-brand: состав мастеров', () => {
    const expected: Record<string, { placeholders: string[]; images: string[] }> = {
        TITLE: {
            placeholders: ['title', 'subtitle', 'meta'],
            images: ['sign-red.png', 'logo-white.png'],
        },
        SECTION: { placeholders: ['number', 'title', 'subtitle'], images: ['logo.png'] },
        SECTION_RED: {
            placeholders: ['number', 'title'],
            images: ['sign-white-15.png', 'logo-white.png'],
        },
        CONTENT: { placeholders: ['title', 'body'], images: ['logo.png'] },
        CONTENT_DARK: {
            placeholders: ['title', 'body'],
            images: ['sign-white-06.png', 'logo-white.png'],
        },
        TWO_COLUMNS: { placeholders: ['title', 'left', 'right'], images: ['logo.png'] },
        KEY_NUMBERS: { placeholders: ['title', 'numbers', 'source'], images: ['logo.png'] },
        KEY_NUMBERS_TILES: { placeholders: ['title', 'numbers'], images: ['logo.png'] },
        IMAGE_SPLIT: { placeholders: ['pic', 'title', 'body'], images: ['logo.png'] },
        STATEMENT: { placeholders: ['quote', 'attribution'], images: ['logo.png'] },
        CLOSING: {
            placeholders: ['headline', 'contacts'],
            images: ['sign-white-15.png', 'logo-white.png'],
        },
        A4_COVER: {
            placeholders: ['title', 'subtitle', 'body'],
            images: ['sign-white-15.png', 'logo-white.png'],
        },
        A4_PAGE: { placeholders: ['meta', 'title', 'subtitle', 'body'], images: ['logo.png'] },
    };

    it.each(Object.entries(expected))('%s: плейсхолдеры и картинки', async (name, want) => {
        const format = A4_NAMES.includes(name) ? 'a4' : 'slide';
        const { layouts } = await build(format);
        const info = must(layouts.get(name));
        expect([...info.placeholders].sort()).toEqual([...want.placeholders].sort());
        expect([...info.images].sort()).toEqual([...want.images].sort());
    });

    it('слайд на мастере создаётся и пишется в файл', async () => {
        const { pres } = await build('slide');
        const slide = pres.addSlide({ masterName: 'TITLE' });
        slide.addText('Заголовок', { placeholder: 'title' });
        const buffer = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
        expect(buffer.byteLength).toBeGreaterThan(1000);
    });
});

describe('synergy-brand: masterArea', () => {
    it('поле контента в дюймах (px макета / 144 для слайдов, / 96 для A4)', () => {
        expect(brand.masterArea('CONTENT')).toEqual({ x: 0.75, y: 2.292, w: 11.833, h: 4.167 });
        expect(brand.masterArea('A4_PAGE')).toEqual({ x: 0.625, y: 2.458, w: 7.021, h: 8.333 });
    });

    it('у каждого мастера поле внутри листа', () => {
        for (const name of SLIDE_NAMES) {
            const a = brand.masterArea(name);
            expect(a.x + a.w).toBeLessThanOrEqual(13.334);
            expect(a.y + a.h).toBeLessThanOrEqual(7.501);
        }
        for (const name of A4_NAMES) {
            const a = brand.masterArea(name);
            expect(a.x + a.w).toBeLessThanOrEqual(8.271);
            expect(a.y + a.h).toBeLessThanOrEqual(11.691);
        }
    });

    it('неизвестный мастер — ошибка с перечнем', () => {
        expect(() => brand.masterArea('NOPE')).toThrow(/Доступны: TITLE/);
    });
});
