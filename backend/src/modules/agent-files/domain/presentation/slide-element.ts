import { PresentationLayoutError } from '../errors';
import { WorkspaceFileName } from '../workspace-file-name';
import { GridArea, type GridAreaInput } from './grid-area';

export const SLIDE_ELEMENT_LIMITS = {
    headingChars: 120,
    paragraphs: 10,
    paragraphChars: 1000,
    listItems: 12,
    listItemChars: 200,
    tableRows: 12,
    tableColumns: 8,
    cellChars: 100,
    categories: 24,
    series: 6,
    seriesNameChars: 60,
    categoryChars: 40,
    metricValueChars: 20,
    metricLabelChars: 80,
    captionChars: 200,
} as const;

export type ChartType = 'bar' | 'line' | 'pie';

export interface ChartSeries {
    readonly name: string;
    readonly values: readonly number[];
}

interface WithArea {
    readonly area?: GridAreaInput;
}

/** Вход от агента: элемент слайда до проверки. */
export type SlideElementInput = WithArea &
    (
        | { readonly kind: 'heading'; readonly text: string }
        | { readonly kind: 'text'; readonly paragraphs: readonly string[] }
        | { readonly kind: 'list'; readonly items: readonly string[]; readonly ordered?: boolean }
        | {
              readonly kind: 'table';
              readonly header: readonly string[];
              readonly rows: readonly (readonly string[])[];
          }
        | {
              readonly kind: 'chart';
              readonly type: ChartType;
              readonly categories: readonly string[];
              readonly series: readonly ChartSeries[];
          }
        | { readonly kind: 'metric'; readonly value: string; readonly label: string }
        | { readonly kind: 'image'; readonly fileName: string; readonly caption?: string }
    );

interface Placed {
    readonly area?: GridArea;
}

/** Проверенный элемент слайда; `area` задана агентом или подставляется шаблоном. */
export type SlideElement = Placed &
    (
        | { readonly kind: 'heading'; readonly text: string }
        | { readonly kind: 'text'; readonly paragraphs: readonly string[] }
        | { readonly kind: 'list'; readonly items: readonly string[]; readonly ordered: boolean }
        | {
              readonly kind: 'table';
              readonly header: readonly string[];
              readonly rows: readonly (readonly string[])[];
          }
        | {
              readonly kind: 'chart';
              readonly type: ChartType;
              readonly categories: readonly string[];
              readonly series: readonly ChartSeries[];
          }
        | { readonly kind: 'metric'; readonly value: string; readonly label: string }
        | {
              readonly kind: 'image';
              readonly fileName: WorkspaceFileName;
              readonly caption?: string;
          }
    );

function fail(message: string): never {
    throw new PresentationLayoutError(message);
}

function requireText(value: string, what: string, max: number): string {
    const trimmed = value.trim();
    if (trimmed.length === 0) fail(`${what}: текст пуст`);
    if (trimmed.length > max) {
        fail(
            `${what}: слишком длинный текст (${String(trimmed.length)} символов, не больше ${String(max)})`,
        );
    }
    return trimmed;
}

function requireTexts(
    values: readonly string[],
    what: string,
    maxCount: number,
    maxChars: number,
): string[] {
    if (values.length === 0) fail(`${what}: нужен хотя бы один пункт`);
    if (values.length > maxCount)
        fail(`${what}: не больше ${String(maxCount)} (передано ${String(values.length)})`);
    return values.map((v) => requireText(v, what, maxChars));
}

function table(input: Extract<SlideElementInput, { kind: 'table' }>): SlideElement {
    const L = SLIDE_ELEMENT_LIMITS;
    if (input.header.length === 0) fail('таблица: нужна строка заголовка');
    if (input.header.length > L.tableColumns) {
        fail(`таблица: не больше ${String(L.tableColumns)} столбцов`);
    }
    if (input.rows.length > L.tableRows) fail(`таблица: не больше ${String(L.tableRows)} строк`);
    const cell = (v: string): string => {
        if (v.length > L.cellChars) fail(`таблица: ячейка длиннее ${String(L.cellChars)} символов`);
        return v.trim();
    };
    const width = input.header.length;
    const rows = input.rows.map((row, i) => {
        if (row.length !== width) {
            fail(
                `таблица: строка ${String(i + 1)} другой ширины (${String(row.length)} вместо ${String(width)})`,
            );
        }
        return row.map(cell);
    });
    return { kind: 'table', header: input.header.map(cell), rows };
}

function chart(input: Extract<SlideElementInput, { kind: 'chart' }>): SlideElement {
    const L = SLIDE_ELEMENT_LIMITS;
    if (input.categories.length === 0) fail('диаграмма: нужна хотя бы одна категория');
    if (input.categories.length > L.categories)
        fail(`диаграмма: не больше ${String(L.categories)} категорий`);
    if (input.series.length === 0) fail('диаграмма: нужен хотя бы один ряд');
    if (input.series.length > L.series) fail(`диаграмма: не больше ${String(L.series)} рядов`);
    if (input.type === 'pie' && input.series.length !== 1)
        fail('диаграмма pie принимает ровно один ряд');
    const series = input.series.map((s) => {
        if (s.values.length !== input.categories.length) {
            fail(
                `диаграмма: в ряду «${s.name}» ${String(s.values.length)} значений, ` +
                    `а категорий ${String(input.categories.length)}`,
            );
        }
        if (s.values.some((v) => !Number.isFinite(v)))
            fail(`диаграмма: в ряду «${s.name}» есть нечисловое значение`);
        return {
            name: requireText(s.name, 'диаграмма: имя ряда', L.seriesNameChars),
            values: [...s.values],
        };
    });
    return {
        kind: 'chart',
        type: input.type,
        categories: input.categories.map((c) =>
            requireText(c, 'диаграмма: категория', L.categoryChars),
        ),
        series,
    };
}

function body(input: SlideElementInput): SlideElement {
    const L = SLIDE_ELEMENT_LIMITS;
    switch (input.kind) {
        case 'heading':
            return { kind: 'heading', text: requireText(input.text, 'заголовок', L.headingChars) };
        case 'text':
            return {
                kind: 'text',
                paragraphs: requireTexts(input.paragraphs, 'текст', L.paragraphs, L.paragraphChars),
            };
        case 'list':
            return {
                kind: 'list',
                items: requireTexts(input.items, 'список', L.listItems, L.listItemChars),
                ordered: input.ordered ?? false,
            };
        case 'table':
            return table(input);
        case 'chart':
            return chart(input);
        case 'metric':
            return {
                kind: 'metric',
                value: requireText(input.value, 'показатель: значение', L.metricValueChars),
                label: requireText(input.label, 'показатель: подпись', L.metricLabelChars),
            };
        case 'image': {
            const caption =
                input.caption === undefined
                    ? undefined
                    : requireText(input.caption, 'подпись изображения', L.captionChars);
            return {
                kind: 'image',
                fileName: WorkspaceFileName.of(input.fileName),
                ...(caption === undefined ? {} : { caption }),
            };
        }
    }
}

export const SlideElement = {
    /** Проверяет содержимое элемента и область; нарушение — `PresentationLayoutError`. */
    of(input: SlideElementInput): SlideElement {
        const checked = body(input);
        return input.area === undefined ? checked : { ...checked, area: GridArea.of(input.area) };
    },
};
