import { PresentationLayoutError } from '../errors';
import { type Box, DEFAULT_SLIDE_GEOMETRY, type GridArea, type SlideGeometry } from './grid-area';
import type { PlacedElement, PlannedSlide, PresentationPlan } from './presentation-plan';
import type { FontSizeRange, PresentationTheme } from './presentation-theme';
import type { SlideElement } from './slide-element';
import { SlideTemplate } from './slide-template';
import type { TextFitter } from './text-fitter';

export const MAX_PRESENTATION_SLIDES = 100;

const CAPTION_HEIGHT = 0.4;
const METRIC_VALUE_SHARE = 0.6;

export interface ImageSize {
    readonly widthPx: number;
    readonly heightPx: number;
}

export interface PlannerSlide {
    readonly template?: SlideTemplate;
    readonly elements: readonly SlideElement[];
    readonly notes?: string;
}

export interface PlanInput {
    readonly slides: readonly PlannerSlide[];
    readonly theme: PresentationTheme;
    readonly imageSizes: ReadonlyMap<string, ImageSize>;
    readonly geometry?: SlideGeometry;
}

/** Раскладка слайдов на сетке: области шаблона или агента, проверка пересечений, подгонка текста. */
export class PresentationPlanner {
    constructor(private readonly fitter: TextFitter) {}

    plan(input: PlanInput): PresentationPlan {
        if (input.slides.length === 0)
            throw new PresentationLayoutError('нужен хотя бы один слайд');
        if (input.slides.length > MAX_PRESENTATION_SLIDES) {
            throw new PresentationLayoutError(
                `не больше ${String(MAX_PRESENTATION_SLIDES)} слайдов (передано ${String(input.slides.length)})`,
            );
        }
        const geometry = input.geometry ?? DEFAULT_SLIDE_GEOMETRY;
        return {
            slides: input.slides.map((slide, index) =>
                this.planSlide(slide, index + 1, input, geometry),
            ),
        };
    }

    private planSlide(
        slide: PlannerSlide,
        number: number,
        input: PlanInput,
        geometry: SlideGeometry,
    ): PlannedSlide {
        const areas = this.resolveAreas(slide, number);
        areas.forEach((area, i) => {
            for (let j = i + 1; j < areas.length; j += 1) {
                if (area.intersects(areas[j] ?? area)) {
                    throw new PresentationLayoutError(
                        `слайд ${String(number)}: элементы ${String(i + 1)} и ${String(j + 1)} пересекаются`,
                    );
                }
            }
        });
        const elements = slide.elements.map((element, i) => {
            return this.place(element, areas[i].toBox(geometry), input, number, i + 1);
        });
        return {
            ...(slide.template === undefined ? {} : { template: slide.template }),
            elements,
            ...(slide.notes === undefined ? {} : { notes: slide.notes }),
        };
    }

    private resolveAreas(slide: PlannerSlide, number: number): GridArea[] {
        const missing = slide.elements.some((e) => e.area === undefined);
        let fromTemplate: GridArea[] = [];
        if (missing) {
            if (slide.template === undefined) {
                const index = slide.elements.findIndex((e) => e.area === undefined);
                throw new PresentationLayoutError(
                    `слайд ${String(number)}, элемент ${String(index + 1)}: нужна область (area) или шаблон слайда`,
                );
            }
            try {
                fromTemplate = SlideTemplate.layout(slide.template, slide.elements);
            } catch (error: unknown) {
                if (error instanceof PresentationLayoutError) {
                    throw new PresentationLayoutError(`слайд ${String(number)}: ${error.message}`);
                }
                throw error;
            }
        }
        return slide.elements.map((element, i) => {
            return element.area ?? fromTemplate[i];
        });
    }

    private place(
        element: SlideElement,
        box: Box,
        input: PlanInput,
        slideNumber: number,
        elementNumber: number,
    ): PlacedElement {
        const { fontSizes } = input.theme;
        const overflow = (): never => {
            throw new PresentationLayoutError(
                `слайд ${String(slideNumber)}, элемент ${String(elementNumber)}: ` +
                    'текст не помещается, сократите текст или увеличьте область',
            );
        };
        const fitText = (
            paragraphs: readonly string[],
            target: Box,
            range: FontSizeRange,
            bold = false,
        ): number => {
            const result = this.fitter.fit({ paragraphs, box: target, range, bold });
            return 'overflow' in result ? overflow() : result.fontSizePt;
        };

        switch (element.kind) {
            case 'heading':
                return {
                    element,
                    box,
                    fontSizePt: fitText([element.text], box, fontSizes.heading, true),
                };
            case 'text':
                return {
                    element,
                    box,
                    fontSizePt: fitText(element.paragraphs, box, fontSizes.body),
                };
            case 'list': {
                const lines = element.items.map(
                    (item, i) => `${element.ordered ? `${String(i + 1)}.` : '•'} ${item}`,
                );
                return { element, box, fontSizePt: fitText(lines, box, fontSizes.body) };
            }
            case 'table': {
                const result = this.fitter.fitTable({
                    header: element.header,
                    rows: element.rows,
                    box,
                    range: fontSizes.table,
                });
                if ('overflow' in result) return overflow();
                return {
                    element,
                    box,
                    fontSizePt: result.fontSizePt,
                    columnWidths: result.columnWidths,
                };
            }
            case 'metric': {
                const valueBox = { ...box, h: box.h * METRIC_VALUE_SHARE };
                const labelBox = {
                    ...box,
                    y: box.y + valueBox.h,
                    h: box.h * (1 - METRIC_VALUE_SHARE),
                };
                const labelFontSizePt = fitText([element.label], labelBox, fontSizes.caption);
                return {
                    element,
                    box,
                    labelFontSizePt,
                    fontSizePt: fitText([element.value], valueBox, fontSizes.metricValue, true),
                };
            }
            case 'chart':
                return { element, box, fontSizePt: fontSizes.caption.maxPt };
            case 'image': {
                const size = input.imageSizes.get(element.fileName.value);
                if (size === undefined || size.widthPx <= 0 || size.heightPx <= 0) {
                    throw new PresentationLayoutError(
                        `слайд ${String(slideNumber)}, элемент ${String(elementNumber)}: ` +
                            `не известен размер изображения «${element.fileName.value}»`,
                    );
                }
                const available = {
                    ...box,
                    h: element.caption === undefined ? box.h : Math.max(box.h - CAPTION_HEIGHT, 0),
                };
                const captionSize =
                    element.caption === undefined
                        ? fontSizes.caption.maxPt
                        : fitText(
                              [element.caption],
                              { ...box, h: CAPTION_HEIGHT },
                              fontSizes.caption,
                          );
                return {
                    element,
                    box: fitImage(available, size),
                    fontSizePt: captionSize,
                };
            }
        }
    }
}

function fitImage(area: Box, size: ImageSize): Box {
    const scale = Math.min(area.w / size.widthPx, area.h / size.heightPx);
    const w = size.widthPx * scale;
    const h = size.heightPx * scale;
    return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}
