import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { PresentationLayoutError } from '../../domain/errors';
import type { PresentationImage } from '../../domain/ports/presentation.port';
import type { PlacedElement, PresentationPlan } from '../../domain/presentation/presentation-plan';
import type { PresentationTheme } from '../../domain/presentation/presentation-theme';
import type { SlideElement } from '../../domain/presentation/slide-element';

const LAYOUT = 'WIDE_16_9';
const LAYOUT_WIDTH = 13.333;
const LAYOUT_HEIGHT = 7.5;
const CAPTION_HEIGHT = 0.4;
const METRIC_VALUE_SHARE = 0.6;
const BULLET_INDENT_PT = 20;

type Slide = PptxGenJS.Slide;
type ChartElement = Extract<SlideElement, { kind: 'chart' }>;

interface Context {
    readonly pptx: PptxGenJS;
    readonly theme: PresentationTheme;
    readonly images: ReadonlyMap<string, PresentationImage>;
}

const frame = (placed: PlacedElement): { x: number; y: number; w: number; h: number } => ({
    x: placed.box.x,
    y: placed.box.y,
    w: placed.box.w,
    h: placed.box.h,
});

function chartData(element: ChartElement): PptxGenJS.OptsChartData[] {
    return element.series.map((s) => ({
        name: s.name,
        labels: [...element.categories],
        values: [...s.values],
    }));
}

function addChart(ctx: Context, slide: Slide, placed: PlacedElement, element: ChartElement): void {
    const { theme } = ctx;
    const types = {
        bar: ctx.pptx.ChartType.bar,
        line: ctx.pptx.ChartType.line,
        pie: ctx.pptx.ChartType.pie,
    } as const;
    const count = element.type === 'pie' ? element.categories.length : element.series.length;
    const colors = Array.from(
        { length: count },
        (_, i) => theme.palette[i % theme.palette.length] ?? theme.accent,
    );
    slide.addChart(types[element.type], chartData(element), {
        ...frame(placed),
        chartColors: colors,
        showLegend: true,
        legendPos: 'b',
        legendFontFace: theme.fontFace,
        legendFontSize: placed.fontSizePt,
        legendColor: theme.text,
        showCatAxisTitle: false,
        catAxisLabelFontFace: theme.fontFace,
        catAxisLabelFontSize: placed.fontSizePt,
        catAxisLabelColor: theme.text,
        valAxisLabelFontFace: theme.fontFace,
        valAxisLabelFontSize: placed.fontSizePt,
        valAxisLabelColor: theme.text,
        ...(element.type === 'pie' ? { showPercent: true, dataLabelColor: theme.text } : {}),
    });
}

function addImage(
    ctx: Context,
    slide: Slide,
    placed: PlacedElement,
    element: Extract<SlideElement, { kind: 'image' }>,
): void {
    const image = ctx.images.get(element.fileName.value);
    if (image === undefined) {
        throw new PresentationLayoutError(`нет данных изображения «${element.fileName.value}»`);
    }
    slide.addImage({
        data: `${image.mediaType};base64,${image.data.toString('base64')}`,
        ...frame(placed),
    });
    if (element.caption !== undefined) {
        slide.addText(element.caption, {
            x: placed.box.x,
            y: placed.box.y + placed.box.h,
            w: placed.box.w,
            h: CAPTION_HEIGHT,
            fontFace: ctx.theme.fontFace,
            fontSize: placed.fontSizePt,
            color: ctx.theme.text,
            align: 'center',
            valign: 'top',
            margin: 0,
        });
    }
}

function addTable(
    ctx: Context,
    slide: Slide,
    placed: PlacedElement,
    element: Extract<SlideElement, { kind: 'table' }>,
): void {
    const { theme } = ctx;
    const cell = (text: string, header: boolean): PptxGenJS.TableCell => ({
        text,
        options: header
            ? { bold: true, color: theme.background, fill: { color: theme.accent } }
            : { color: theme.text },
    });
    const rows: PptxGenJS.TableRow[] = [
        element.header.map((h) => cell(h, true)),
        ...element.rows.map((row) => row.map((c) => cell(c, false))),
    ];
    const widths =
        placed.columnWidths ?? element.header.map(() => placed.box.w / element.header.length);
    slide.addTable(rows, {
        x: placed.box.x,
        y: placed.box.y,
        w: placed.box.w,
        colW: [...widths],
        fontFace: theme.fontFace,
        fontSize: placed.fontSizePt,
        border: { type: 'solid', pt: 0.5, color: 'BFBFBF' },
        valign: 'middle',
    });
}

function addElement(ctx: Context, slide: Slide, placed: PlacedElement): void {
    const { theme } = ctx;
    const { element } = placed;
    const base = {
        ...frame(placed),
        fontFace: theme.fontFace,
        fontSize: placed.fontSizePt,
        color: theme.text,
        margin: 0,
    };
    switch (element.kind) {
        case 'heading':
            slide.addText(element.text, { ...base, bold: true, valign: 'middle' });
            return;
        case 'text':
            slide.addText(
                element.paragraphs.map((text) => ({ text, options: { breakLine: true } })),
                { ...base, valign: 'top', paraSpaceAfter: 6 },
            );
            return;
        case 'list':
            slide.addText(
                element.items.map((text) => ({
                    text,
                    options: {
                        breakLine: true,
                        bullet: element.ordered
                            ? { type: 'number' as const, indent: BULLET_INDENT_PT }
                            : { indent: BULLET_INDENT_PT },
                    },
                })),
                { ...base, valign: 'top', paraSpaceAfter: 6 },
            );
            return;
        case 'metric': {
            const valueHeight = placed.box.h * METRIC_VALUE_SHARE;
            const range = theme.fontSizes.caption;
            const labelSize =
                placed.labelFontSizePt ??
                Math.max(range.minPt, Math.min(range.maxPt, Math.floor(placed.fontSizePt / 2)));
            slide.addText(element.value, {
                ...base,
                h: valueHeight,
                color: theme.accent,
                bold: true,
                align: 'center',
                valign: 'bottom',
            });
            slide.addText(element.label, {
                ...base,
                y: placed.box.y + valueHeight,
                h: placed.box.h - valueHeight,
                fontSize: labelSize,
                align: 'center',
                valign: 'top',
            });
            return;
        }
        case 'table':
            addTable(ctx, slide, placed, element);
            return;
        case 'chart':
            addChart(ctx, slide, placed, element);
            return;
        case 'image':
            addImage(ctx, slide, placed, element);
            return;
    }
}

/** Собирает pptx 16:9 из плана раскладки: тема задаёт фон, шрифт и цвета, тексты идут как данные. */
export async function buildPptx(
    plan: PresentationPlan,
    theme: PresentationTheme,
    images: ReadonlyMap<string, PresentationImage>,
): Promise<Buffer> {
    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: LAYOUT, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT });
    pptx.layout = LAYOUT;
    const ctx: Context = { pptx, theme, images };
    for (const planned of plan.slides) {
        const slide = pptx.addSlide();
        slide.background = { color: theme.background };
        for (const placed of planned.elements) addElement(ctx, slide, placed);
        if (planned.notes !== undefined) slide.addNotes(planned.notes);
    }
    const output = await pptx.write({ outputType: 'nodebuffer' });
    if (!Buffer.isBuffer(output)) throw new Error('pptxgenjs вернул не Buffer');
    return uniqueShapeIds(output);
}

/**
 * pptxgenjs ставит всем фигурам слайда один и тот же `id`; для точечной правки по `id` нужны
 * уникальные в пределах слайда: нумеруем `p:cNvPr` подряд с 1 (корень дерева фигур остаётся 1).
 */
async function uniqueShapeIds(file: Buffer): Promise<Buffer> {
    const zip = await JSZip.loadAsync(file);
    const slides = Object.keys(zip.files).filter((name) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(name),
    );
    for (const name of slides) {
        const xml = await zip.file(name)?.async('string');
        if (xml === undefined) continue;
        let next = 0;
        zip.file(
            name,
            xml.replace(/<p:cNvPr id="\d+"/g, () => {
                next += 1;
                return `<p:cNvPr id="${String(next)}"`;
            }),
        );
    }
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
