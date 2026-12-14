import { InvalidRemoteSpecError } from '../errors';
import { WorkspaceFileName } from '../workspace-file-name';
import { NormalizedSlideBox } from './normalized-slide-box';
import { RemoteFileId } from './remote-file-id';

export const MAX_SLIDE_TITLE_LENGTH = 200;
export const MAX_SLIDE_BODY_PARAGRAPHS = 40;
export const MAX_SLIDE_OPERATIONS = 50;
export const MAX_SLIDE_ELEMENTS = 30;
const MAX_TEXT_LENGTH = 5000;
const MAX_FIND_LENGTH = 500;

export const SLIDE_LAYOUTS = [
    'TITLE',
    'TITLE_AND_BODY',
    'SECTION_HEADER',
    'TITLE_AND_TWO_COLUMNS',
    'BIG_NUMBER',
    'TITLE_ONLY',
    'BLANK',
] as const;
export type SlideLayoutName = (typeof SLIDE_LAYOUTS)[number];
export type SlideLayout = SlideLayoutName | { templateLayout: string };

export type SlideElement =
    | { type: 'textBox'; text: string; fontSize?: number; box: NormalizedSlideBox }
    | { type: 'image'; fileName: WorkspaceFileName; box: NormalizedSlideBox }
    | { type: 'sheetsChart'; fileId: RemoteFileId; chartId: number; box: NormalizedSlideBox };

export interface SlideSpec {
    layout: SlideLayout;
    title?: string;
    body?: string[];
    elements: SlideElement[];
}

export type SlideOperation =
    | { type: 'insertSlide'; position: number; slide: SlideSpec }
    | { type: 'replaceSlide'; slideNumber: number; slide: SlideSpec }
    | { type: 'deleteSlide'; slideNumber: number }
    | { type: 'moveSlide'; from: number; to: number }
    | {
          type: 'replaceText';
          find: string;
          replace: string;
          matchCase: boolean;
          slideNumber?: number;
      };

function fail(message: string): never {
    throw new InvalidRemoteSpecError(message);
}

function record(input: unknown, what: string): Record<string, unknown> {
    if (typeof input !== 'object' || input === null || Array.isArray(input))
        return fail(`${what} должен быть объектом`);
    return input as Record<string, unknown>;
}

function slideNumber(value: unknown, label: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
        return fail(`${label} — целое число ≥ 1`);
    return value;
}

function parseLayout(value: unknown): SlideLayout {
    if (typeof value === 'string') {
        if (SLIDE_LAYOUTS.includes(value as SlideLayoutName)) return value as SlideLayoutName;
        return fail(`Неизвестный макет «${value}»; доступны: ${SLIDE_LAYOUTS.join(', ')}`);
    }
    if (typeof value === 'object' && value !== null) {
        const name = (value as { templateLayout?: unknown }).templateLayout;
        if (typeof name === 'string' && name.length >= 1 && name.length <= 200)
            return { templateLayout: name };
    }
    return fail('layout — имя макета из набора или { templateLayout: "имя макета шаблона" }');
}

function parseBox(value: unknown): NormalizedSlideBox {
    const raw = record(value, 'box');
    const { x, y, width, height } = raw;
    if (
        typeof x !== 'number' ||
        typeof y !== 'number' ||
        typeof width !== 'number' ||
        typeof height !== 'number'
    )
        return fail('Координаты box (x, y, width, height) должны быть числами');
    return NormalizedSlideBox.of({ x, y, width, height });
}

function parseElement(input: unknown): SlideElement {
    const raw = record(input, 'Элемент слайда');
    switch (raw.type) {
        case 'textBox': {
            if (typeof raw.text !== 'string' || raw.text.length > MAX_TEXT_LENGTH)
                return fail(`Текст блока — строка до ${String(MAX_TEXT_LENGTH)} символов`);
            const element: SlideElement = {
                type: 'textBox',
                text: raw.text,
                box: parseBox(raw.box),
            };
            if (raw.fontSize !== undefined) {
                if (typeof raw.fontSize !== 'number' || raw.fontSize < 6 || raw.fontSize > 200)
                    return fail('fontSize — число от 6 до 200');
                element.fontSize = raw.fontSize;
            }
            return element;
        }
        case 'image':
            if (typeof raw.fileName !== 'string') return fail('image требует fileName');
            return {
                type: 'image',
                fileName: WorkspaceFileName.of(raw.fileName),
                box: parseBox(raw.box),
            };
        case 'sheetsChart': {
            if (typeof raw.fileId !== 'string') return fail('sheetsChart требует fileId таблицы');
            const chartId = raw.chartId;
            if (typeof chartId !== 'number' || !Number.isInteger(chartId))
                return fail('chartId — целое число');
            return {
                type: 'sheetsChart',
                fileId: RemoteFileId.of(raw.fileId),
                chartId,
                box: parseBox(raw.box),
            };
        }
        default:
            return fail('Неизвестный тип элемента слайда (textBox, image, sheetsChart)');
    }
}

/** Содержимое одного слайда: макет, заголовок, тело и свободные элементы. */
export const SlideSpec = {
    of(input: unknown): SlideSpec {
        const raw = record(input, 'Слайд');
        const spec: SlideSpec = { layout: parseLayout(raw.layout), elements: [] };
        if (raw.title !== undefined) {
            if (typeof raw.title !== 'string' || raw.title.length > MAX_SLIDE_TITLE_LENGTH)
                return fail(
                    `Заголовок слайда — строка до ${String(MAX_SLIDE_TITLE_LENGTH)} символов`,
                );
            spec.title = raw.title;
        }
        if (raw.body !== undefined) {
            if (
                !Array.isArray(raw.body) ||
                raw.body.length > MAX_SLIDE_BODY_PARAGRAPHS ||
                !raw.body.every((p) => typeof p === 'string' && p.length <= MAX_TEXT_LENGTH)
            )
                return fail(`Тело слайда — до ${String(MAX_SLIDE_BODY_PARAGRAPHS)} абзацев-строк`);
            spec.body = raw.body as string[];
        }
        if (raw.elements !== undefined) {
            if (!Array.isArray(raw.elements) || raw.elements.length > MAX_SLIDE_ELEMENTS)
                return fail(`Элементов на слайде не больше ${String(MAX_SLIDE_ELEMENTS)}`);
            spec.elements = raw.elements.map(parseElement);
        }
        return spec;
    },
};

/** Операция над презентацией. Номера слайдов считаются с 1. */
export const SlideOperation = {
    of(input: unknown): SlideOperation {
        const raw = record(input, 'Операция над презентацией');
        switch (raw.type) {
            case 'insertSlide':
                return {
                    type: 'insertSlide',
                    position: slideNumber(raw.position, 'position'),
                    slide: SlideSpec.of(raw.slide),
                };
            case 'replaceSlide':
                return {
                    type: 'replaceSlide',
                    slideNumber: slideNumber(raw.slideNumber, 'slideNumber'),
                    slide: SlideSpec.of(raw.slide),
                };
            case 'deleteSlide':
                return {
                    type: 'deleteSlide',
                    slideNumber: slideNumber(raw.slideNumber, 'slideNumber'),
                };
            case 'moveSlide':
                return {
                    type: 'moveSlide',
                    from: slideNumber(raw.from, 'from'),
                    to: slideNumber(raw.to, 'to'),
                };
            case 'replaceText': {
                if (
                    typeof raw.find !== 'string' ||
                    raw.find.length < 1 ||
                    raw.find.length > MAX_FIND_LENGTH
                )
                    return fail(`Искомый текст — от 1 до ${String(MAX_FIND_LENGTH)} символов`);
                if (typeof raw.replace !== 'string') return fail('replace — строка');
                const op: SlideOperation = {
                    type: 'replaceText',
                    find: raw.find,
                    replace: raw.replace,
                    matchCase: raw.matchCase === true,
                };
                if (raw.slideNumber !== undefined)
                    op.slideNumber = slideNumber(raw.slideNumber, 'slideNumber');
                return op;
            }
            default:
                return fail('Неизвестный тип операции над презентацией');
        }
    },
};

export const SlideOperations = {
    /** Пачка операций одного вызова: не больше 50. */
    batch(inputs: readonly unknown[]): SlideOperation[] {
        if (inputs.length > MAX_SLIDE_OPERATIONS)
            return fail(
                `Слишком много операций за вызов: ${String(inputs.length)} (максимум ${String(MAX_SLIDE_OPERATIONS)})`,
            );
        return inputs.map((input) => SlideOperation.of(input));
    },
};
