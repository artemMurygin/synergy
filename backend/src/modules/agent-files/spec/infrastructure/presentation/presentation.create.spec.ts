import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { PresentationTheme } from '../../../domain/presentation/presentation-theme';
import type {
    PlacedElement,
    PresentationPlan,
} from '../../../domain/presentation/presentation-plan';
import { WorkspaceFileName } from '../../../domain/workspace-file-name';
import { Presentation } from '../../../infrastructure/presentation/presentation';

const theme = PresentationTheme.of({
    fontFace: 'Arial',
    text: '222222',
    background: 'FFFFFF',
    accent: 'C0392B',
    palette: ['1F77B4', 'FF7F0E', '2CA02C'],
    fontSizes: {
        heading: { minPt: 24, maxPt: 40 },
        body: { minPt: 14, maxPt: 24 },
        table: { minPt: 10, maxPt: 18 },
        metricValue: { minPt: 28, maxPt: 60 },
        caption: { minPt: 10, maxPt: 14 },
    },
});

const box = { x: 0.5, y: 0.5, w: 6, h: 2 };
const placed = (
    element: PlacedElement['element'],
    fontSizePt: number,
    extra: Partial<PlacedElement> = {},
): PlacedElement => ({ element, box, fontSizePt, ...extra });

const plan = (elements: PlacedElement[][], notes?: string[]): PresentationPlan => ({
    slides: elements.map((els, i) => ({
        elements: els,
        ...(notes?.[i] === undefined ? {} : { notes: notes[i] }),
    })),
});

async function build(p: PresentationPlan, images = new Map()): Promise<JSZip> {
    const buffer = await new Presentation().create({ plan: p, theme, images });
    return JSZip.loadAsync(buffer);
}

async function partText(zip: JSZip, name: string | undefined): Promise<string> {
    const file = name === undefined ? null : zip.file(name);
    if (file === null) throw new Error(`в архиве нет части ${String(name)}`);
    return file.async('string');
}

const slideXml = (zip: JSZip, n: number): Promise<string> =>
    partText(zip, `ppt/slides/slide${String(n)}.xml`);

describe('Presentation.create', () => {
    it('создаёт слайды 16:9 по числу слайдов плана', async () => {
        const zip = await build(
            plan([
                [placed({ kind: 'heading', text: 'Первый' }, 32)],
                [placed({ kind: 'heading', text: 'Второй' }, 32)],
            ]),
        );
        expect(
            Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)),
        ).toHaveLength(2);
        const presentation = await partText(zip, 'ppt/presentation.xml');
        const size = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(presentation);
        expect(Number(size?.[1]) / Number(size?.[2])).toBeCloseTo(16 / 9, 2);
    });

    it('заголовок: текст, шрифт и размер темы', async () => {
        const zip = await build(plan([[placed({ kind: 'heading', text: 'Итоги года' }, 32)]]));
        const xml = await slideXml(zip, 1);
        expect(xml).toContain('Итоги года');
        expect(xml).toContain('sz="3200"');
        expect(xml).toContain('typeface="Arial"');
    });

    it('текст: абзацы как данные, спецсимволы экранируются', async () => {
        const zip = await build(
            plan([[placed({ kind: 'text', paragraphs: ['Один & <два>', 'Три'] }, 18)]]),
        );
        const xml = await slideXml(zip, 1);
        expect(xml).toContain('Один &amp; &lt;два&gt;');
        expect(xml).toContain('Три');
        expect(xml).toContain('sz="1800"');
    });

    it('список: маркеры и нумерация', async () => {
        const bullets = await slideXml(
            await build(plan([[placed({ kind: 'list', items: ['А', 'Б'], ordered: false }, 18)]])),
            1,
        );
        expect(bullets).toContain('<a:buChar');
        const numbered = await slideXml(
            await build(plan([[placed({ kind: 'list', items: ['А', 'Б'], ordered: true }, 18)]])),
            1,
        );
        expect(numbered).toContain('<a:buAutoNum');
    });

    it('показатель: значение цветом акцента и подпись', async () => {
        const xml = await slideXml(
            await build(plan([[placed({ kind: 'metric', value: '42%', label: 'Рост' }, 48)]])),
            1,
        );
        expect(xml).toContain('42%');
        expect(xml).toContain('Рост');
        expect(xml).toContain('C0392B');
        expect(xml).toContain('sz="4800"');
    });

    it('подпись показателя: берётся размер из плана, а не половина размера значения', async () => {
        const xml = await slideXml(
            await build(
                plan([
                    [
                        placed({ kind: 'metric', value: '42%', label: 'Рост' }, 48, {
                            labelFontSizePt: 11,
                        }),
                    ],
                ]),
            ),
            1,
        );
        expect(xml).toContain('sz="1100"');
    });

    it('таблица: заголовок выделен, ширины столбцов из плана', async () => {
        const xml = await slideXml(
            await build(
                plan([
                    [
                        placed(
                            {
                                kind: 'table',
                                header: ['Имя', 'Цена'],
                                rows: [['Болт', '10']],
                            },
                            12,
                            { columnWidths: [4, 2] },
                        ),
                    ],
                ]),
            ),
            1,
        );
        expect(xml).toContain('<a:tbl>');
        expect(xml).toContain('Болт');
        expect(xml).toContain('b="1"');
        expect(xml).toContain('sz="1200"');
        expect(xml).toContain(`w="${String(4 * 914400)}"`);
        expect(xml).toContain(`w="${String(2 * 914400)}"`);
    });

    it('заметки докладчика попадают в notesSlide', async () => {
        const zip = await build(
            plan([[placed({ kind: 'heading', text: 'С заметкой' }, 32)]], ['Расскажи про рост']),
        );
        const notes = Object.keys(zip.files).find((f) =>
            /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f),
        );
        expect(notes).toBeDefined();
        expect(await partText(zip, notes)).toContain('Расскажи про рост');
    });

    it('фон темы применяется к слайду', async () => {
        const xml = await slideXml(
            await build(plan([[placed({ kind: 'heading', text: 'Фон' }, 32)]])),
            1,
        );
        expect(xml).toContain('FFFFFF');
    });
});

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);

describe('Presentation.create: диаграммы и изображения', () => {
    const chart = (
        type: 'bar' | 'line' | 'pie',
        series: { name: string; values: number[] }[],
    ): PlacedElement => placed({ kind: 'chart', type, categories: ['Q1', 'Q2'], series }, 12);

    const chartXml = async (zip: JSZip): Promise<string> => {
        const name = Object.keys(zip.files).find((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f));
        return partText(zip, name);
    };

    it('столбчатая: тип, значения, цвета палитры, категории и легенда', async () => {
        const zip = await build(
            plan([
                [
                    chart('bar', [
                        { name: 'Выручка', values: [10, 20] },
                        { name: 'Затраты', values: [5, 8] },
                    ]),
                ],
            ]),
        );
        const xml = await chartXml(zip);
        expect(xml).toContain('<c:barChart>');
        expect(xml).toContain('Выручка');
        expect(xml).toContain('<c:v>20</c:v>');
        expect(xml).toContain('Q1');
        expect(xml).toContain('1F77B4');
        expect(xml).toContain('FF7F0E');
        expect(xml).toContain('<c:legend>');
    });

    it('линейная диаграмма', async () => {
        const xml = await chartXml(
            await build(plan([[chart('line', [{ name: 'Тренд', values: [1, 3] }])]])),
        );
        expect(xml).toContain('<c:lineChart>');
        expect(xml).toContain('<c:v>3</c:v>');
    });

    it('круговая диаграмма: цвета палитры по секторам', async () => {
        const xml = await chartXml(
            await build(plan([[chart('pie', [{ name: 'Доли', values: [60, 40] }])]])),
        );
        expect(xml).toContain('<c:pieChart>');
        expect(xml).toContain('1F77B4');
        expect(xml).toContain('FF7F0E');
    });

    it('изображение: файл в ppt/media и подпись', async () => {
        const images = new Map([['logo.png', { mediaType: 'image/png', data: PNG }]]);
        const zip = await build(
            plan([
                [
                    placed(
                        {
                            kind: 'image',
                            fileName: WorkspaceFileName.of('logo.png'),
                            caption: 'Логотип',
                        },
                        12,
                    ),
                ],
            ]),
            images,
        );
        expect(Object.keys(zip.files).some((f) => /^ppt\/media\/.+/.test(f))).toBe(true);
        expect(await slideXml(zip, 1)).toContain('Логотип');
    });

    it('изображение без данных в images — понятная ошибка', async () => {
        await expect(
            build(
                plan([[placed({ kind: 'image', fileName: WorkspaceFileName.of('нет.png') }, 12)]]),
            ),
        ).rejects.toThrow('нет.png');
    });
});
