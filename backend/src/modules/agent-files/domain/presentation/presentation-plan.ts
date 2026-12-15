import type { Box } from './grid-area';
import type { SlideElement } from './slide-element';
import type { SlideTemplate } from './slide-template';

/** Элемент слайда с вычисленным положением; `columnWidths` (дюймы) есть только у таблицы. */
export interface PlacedElement {
    readonly element: SlideElement;
    readonly box: Box;
    readonly fontSizePt: number;
    readonly columnWidths?: readonly number[];
    /** Размер шрифта подписи показателя (metric): подобран под область подписи. */
    readonly labelFontSizePt?: number;
}

export interface PlannedSlide {
    readonly template?: SlideTemplate;
    readonly elements: readonly PlacedElement[];
    readonly notes?: string;
}

/** Результат раскладки презентации: каждый элемент в дюймах и с размером шрифта. */
export interface PresentationPlan {
    readonly slides: readonly PlannedSlide[];
}
