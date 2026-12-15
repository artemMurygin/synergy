import { describe, expect, it } from 'vitest';
import { PresentationLayoutError } from '../../../domain/errors';
import { PresentationPlanner } from '../../../domain/presentation/presentation-planner';
import { PresentationTheme } from '../../../domain/presentation/presentation-theme';
import { SlideElement, type SlideElementInput } from '../../../domain/presentation/slide-element';
import { TextFitter } from '../../../domain/presentation/text-fitter';
import { MonospaceTextMeasure } from '../../support/presentation-doubles';

const theme = PresentationTheme.of({
    fontFace: 'Arial',
    text: '222222',
    background: 'FFFFFF',
    accent: '0055AA',
    palette: ['0055AA', 'CC3300', '229944'],
    fontSizes: {
        heading: { minPt: 20, maxPt: 32 },
        body: { minPt: 12, maxPt: 20 },
        table: { minPt: 10, maxPt: 14 },
        metricValue: { minPt: 24, maxPt: 44 },
        caption: { minPt: 10, maxPt: 12 },
    },
});

const planner = new PresentationPlanner(new TextFitter(new MonospaceTextMeasure()));

const el = (input: SlideElementInput): SlideElement => SlideElement.of(input);
const heading = (text = 'Заголовок'): SlideElementInput => ({ kind: 'heading', text });
const body = (text = 'Текст'): SlideElementInput => ({ kind: 'text', paragraphs: [text] });
const noImages = new Map<string, { widthPx: number; heightPx: number }>();

function plan(
    slides: { template?: 'content'; elements: SlideElement[] }[],
    imageSizes = noImages,
): ReturnType<PresentationPlanner['plan']> {
    return planner.plan({ slides, theme, imageSizes });
}

function messageOf(fn: () => unknown): string {
    try {
        fn();
    } catch (error: unknown) {
        if (error instanceof PresentationLayoutError) return error.message;
        throw error;
    }
    throw new Error('ожидалась PresentationLayoutError');
}

describe('PresentationPlanner', () => {
    it('элементы без area получают области шаблона', () => {
        const result = plan([{ template: 'content', elements: [el(heading()), el(body())] }]);
        const [slide] = result.slides;
        expect(slide.elements).toHaveLength(2);
        const [title, text] = slide.elements;
        expect(title.box.y).toBeCloseTo(0.5, 5);
        expect(text.box.y).toBeGreaterThan(title.box.y + title.box.h - 1e-9);
        expect(title.fontSizePt).toBe(32);
        expect(text.fontSizePt).toBe(20);
    });

    it('элемент с area использует свою область', () => {
        const result = plan([
            {
                elements: [
                    el({ ...heading(), area: { col: 1, row: 1, colSpan: 6, rowSpan: 1 } }),
                    el({ ...body(), area: { col: 7, row: 1, colSpan: 6, rowSpan: 2 } }),
                ],
            },
        ]);
        const [left, right] = result.slides[0].elements;
        expect(left.box.x).toBeCloseTo(0.5, 5);
        expect(right.box.x).toBeGreaterThan(6);
    });

    it('пересечение областей — ошибка с номерами слайда и элементов', () => {
        const area = { col: 1, row: 1, colSpan: 4, rowSpan: 2 };
        const message = messageOf(() =>
            plan([
                { elements: [el({ ...heading(), area }), el({ ...body(), area })] },
                { elements: [el({ ...heading(), area }), el({ ...body(), area })] },
            ]),
        );
        expect(message).toBe('слайд 1: элементы 1 и 2 пересекаются');
    });

    it('элемент без области и без шаблона — ошибка', () => {
        expect(messageOf(() => plan([{ elements: [el(heading())] }]))).toContain('слайд 1');
    });

    it('текст, не помещающийся при минимальном шрифте, — ошибка с номером слайда и элемента', () => {
        const long = 'слово '.repeat(2000);
        const message = messageOf(() =>
            plan([
                { template: 'content', elements: [el(heading()), el(body('ok'))] },
                { template: 'content', elements: [el(heading()), el(body(long.slice(0, 1000)))] },
                {
                    template: 'content',
                    elements: [
                        el(heading()),
                        el({
                            kind: 'text',
                            paragraphs: Array.from({ length: 10 }, () => long.slice(0, 1000)),
                        }),
                    ],
                },
            ]),
        );
        expect(message).toBe(
            'слайд 3, элемент 2: текст не помещается, сократите текст или увеличьте область',
        );
    });

    it('таблица подгоняется целиком и получает ширины столбцов', () => {
        const result = plan([
            {
                elements: [
                    el({
                        kind: 'table',
                        header: ['Имя', 'Описание'],
                        rows: [['a', 'длинное описание']],
                        area: { col: 1, row: 1, colSpan: 12, rowSpan: 3 },
                    }),
                ],
            },
        ]);
        const placed = result.slides[0].elements[0];
        expect(placed.columnWidths).toHaveLength(2);
        expect(placed.fontSizePt).toBe(14);
    });

    it('переполнение таблицы — ошибка', () => {
        const rows = Array.from({ length: 12 }, () => ['слово '.repeat(10), 'слово '.repeat(10)]);
        const message = messageOf(() =>
            plan([
                {
                    elements: [
                        el({
                            kind: 'table',
                            header: ['a', 'b'],
                            rows,
                            area: { col: 1, row: 1, colSpan: 2, rowSpan: 1 },
                        }),
                    ],
                },
            ]),
        );
        expect(message).toBe(
            'слайд 1, элемент 1: текст не помещается, сократите текст или увеличьте область',
        );
    });

    it('изображение вписывается в область с сохранением пропорций', () => {
        const sizes = new Map([['wide.png', { widthPx: 2000, heightPx: 1000 }]]);
        const result = plan(
            [
                {
                    elements: [
                        el({
                            kind: 'image',
                            fileName: 'wide.png',
                            area: { col: 1, row: 1, colSpan: 6, rowSpan: 6 },
                        }),
                    ],
                },
            ],
            sizes,
        );
        const box = result.slides[0].elements[0].box;
        expect(box).toBeDefined();
        expect(box.w / box.h).toBeCloseTo(2, 5);
        expect(box.w).toBeLessThanOrEqual(6.5);
    });

    it('изображение без известного размера — ошибка', () => {
        const message = messageOf(() =>
            plan([
                {
                    elements: [
                        el({
                            kind: 'image',
                            fileName: 'x.png',
                            area: { col: 1, row: 1, colSpan: 6, rowSpan: 6 },
                        }),
                    ],
                },
            ]),
        );
        expect(message).toContain('слайд 1, элемент 1');
    });

    it('не больше 100 слайдов', () => {
        const slide = { template: 'content' as const, elements: [el(heading()), el(body())] };
        expect(plan(Array.from({ length: 100 }, () => slide)).slides).toHaveLength(100);
        expect(() => plan(Array.from({ length: 101 }, () => slide))).toThrow(
            PresentationLayoutError,
        );
    });

    it('показатель и диаграмма получают размер шрифта', () => {
        const result = planner.plan({
            slides: [
                {
                    template: 'metrics',
                    elements: [
                        el(heading()),
                        el({ kind: 'metric', value: '42', label: 'клиентов' }),
                        el({ kind: 'metric', value: '7', label: 'офисов' }),
                    ],
                },
            ],
            theme,
            imageSizes: noImages,
        });
        expect(result.slides[0].elements[1].fontSizePt).toBe(44);
    });

    it('подпись показателя получает размер шрифта, подобранный под её область', () => {
        const label = 'Средняя длительность разговора';
        const result = plan([
            {
                elements: [
                    el({
                        kind: 'metric',
                        value: '48,9%',
                        label,
                        area: { col: 1, row: 2, colSpan: 3, rowSpan: 1 },
                    }),
                ],
            },
        ]);
        const [metric] = result.slides[0].elements;
        const size = metric.labelFontSizePt;
        expect(size).toBeDefined();
        expect(size).toBeGreaterThanOrEqual(10);
        expect(size).toBeLessThanOrEqual(12);
    });
});
