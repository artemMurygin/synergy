import { InvalidRemoteSpecError } from '../errors';

export const MAX_SPREADSHEET_OPERATIONS = 200;
export const MAX_SHEET_NAME_LENGTH = 100;

export const CHART_TYPES = ['COLUMN', 'BAR', 'LINE', 'AREA', 'PIE', 'SCATTER'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const CONDITION_TYPES = [
    'greaterThan',
    'lessThan',
    'equals',
    'notEquals',
    'between',
    'textContains',
    'isEmpty',
    'isNotEmpty',
] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

const CONDITION_ARITY: Record<ConditionType, number> = {
    greaterThan: 1,
    lessThan: 1,
    equals: 1,
    notEquals: 1,
    between: 2,
    textContains: 1,
    isEmpty: 0,
    isNotEmpty: 0,
};

export const HORIZONTAL_ALIGNMENTS = ['LEFT', 'CENTER', 'RIGHT'] as const;
export type HorizontalAlignment = (typeof HORIZONTAL_ALIGNMENTS)[number];

/** Ячейка: текст (никогда не формула) или формула из поля `formula`. */
export type CellValue =
    { text: string } | { number: number } | { boolean: boolean } | { formula: string } | null;

export type SpreadsheetOperation =
    | { type: 'writeRange'; sheet: string; range: string; values: CellValue[][] }
    | {
          type: 'formatRange';
          sheet: string;
          range: string;
          bold?: boolean;
          italic?: boolean;
          wrap?: boolean;
          backgroundColor?: string;
          textColor?: string;
          numberFormat?: string;
          horizontalAlignment?: HorizontalAlignment;
      }
    | {
          type: 'conditionalFormat';
          sheet: string;
          range: string;
          condition: { type: ConditionType; values: string[] };
          backgroundColor?: string;
          textColor?: string;
      }
    | { type: 'addSheet'; name: string }
    | { type: 'removeSheet'; name: string }
    | { type: 'renameSheet'; name: string; newName: string }
    | { type: 'freeze'; sheet: string; rows?: number; columns?: number }
    | {
          type: 'columnWidth';
          sheet: string;
          startColumn: string;
          endColumn: string;
          pixels: number;
      }
    | {
          type: 'addChart';
          sheet: string;
          chartType: ChartType;
          dataRanges: string[];
          categoryRange?: string;
          title?: string;
      };

const CELL = '[A-Z]{1,3}[1-9][0-9]{0,6}';
const A1_PATTERN = new RegExp(`^(${CELL})(?::(${CELL}))?$`);
const COLUMN_PATTERN = /^[A-Z]{1,3}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const FORBIDDEN_SHEET_CHARS = /[[\]*?:/\\]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function fail(message: string): never {
    throw new InvalidRemoteSpecError(message);
}

function columnIndex(letters: string): number {
    let result = 0;
    for (const char of letters) result = result * 26 + (char.charCodeAt(0) - 64);
    return result;
}

function splitCell(cell: string): { column: number; row: number } {
    const match = /^([A-Z]+)(\d+)$/.exec(cell);
    return { column: columnIndex(match?.[1] ?? 'A'), row: Number(match?.[2] ?? 1) };
}

function a1Range(value: unknown, label = 'Диапазон'): string {
    if (typeof value !== 'string') return fail(`${label} должен быть строкой в нотации A1`);
    const match = A1_PATTERN.exec(value);
    if (!match)
        return fail(
            `${label} «${value}» не в нотации A1 (например A1 или A1:C10, без имени листа)`,
        );
    const end = match[2];
    if (end) {
        const from = splitCell(match[1]);
        const to = splitCell(end);
        if (to.column < from.column || to.row < from.row)
            return fail(`${label} «${value}»: конец диапазона раньше начала`);
    }
    return value;
}

function sheetName(value: unknown, label = 'Имя листа'): string {
    if (typeof value !== 'string' || value.length < 1 || value.length > MAX_SHEET_NAME_LENGTH)
        return fail(`${label} — строка от 1 до ${String(MAX_SHEET_NAME_LENGTH)} символов`);
    if (
        FORBIDDEN_SHEET_CHARS.test(value) ||
        CONTROL_CHARS.test(value) ||
        value.startsWith("'") ||
        value.endsWith("'") ||
        value.trim().length === 0
    )
        return fail(`${label} «${value}» содержит недопустимые символы`);
    return value;
}

function color(value: unknown, label: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !COLOR_PATTERN.test(value))
        return fail(`${label}: цвет в формате #RRGGBB`);
    return value;
}

function optionalBool(value: unknown, label: string): boolean | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'boolean') return fail(`${label} должно быть true или false`);
    return value;
}

function cell(value: unknown): CellValue {
    if (value === null) return null;
    if (typeof value === 'string') return { text: value };
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return fail('Числовое значение ячейки должно быть конечным');
        return { number: value };
    }
    if (typeof value === 'boolean') return { boolean: value };
    if (typeof value === 'object' && !Array.isArray(value)) {
        const formula = (value as { formula?: unknown }).formula;
        if (typeof formula === 'string' && formula.startsWith('=') && formula.length > 1)
            return { formula };
        return fail('Формула задаётся как {formula: "=..."} и начинается с «=»');
    }
    return fail('Недопустимое значение ячейки');
}

function nonNegativeInt(value: unknown, label: string): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
        return fail(`${label} — целое число ≥ 0`);
    return value;
}

function parseOperation(input: unknown): SpreadsheetOperation {
    if (typeof input !== 'object' || input === null || Array.isArray(input))
        return fail('Операция над таблицей должна быть объектом');
    const raw = input as Record<string, unknown>;
    switch (raw.type) {
        case 'writeRange': {
            const values = raw.values;
            if (!Array.isArray(values) || values.length === 0 || !values.every(Array.isArray))
                return fail('values — непустой двумерный массив');
            return {
                type: 'writeRange',
                sheet: sheetName(raw.sheet),
                range: a1Range(raw.range),
                values: (values as unknown[][]).map((row) => row.map(cell)),
            };
        }
        case 'formatRange': {
            const op: SpreadsheetOperation = {
                type: 'formatRange',
                sheet: sheetName(raw.sheet),
                range: a1Range(raw.range),
            };
            const bold = optionalBool(raw.bold, 'bold');
            const italic = optionalBool(raw.italic, 'italic');
            const wrap = optionalBool(raw.wrap, 'wrap');
            const backgroundColor = color(raw.backgroundColor, 'backgroundColor');
            const textColor = color(raw.textColor, 'textColor');
            if (bold !== undefined) op.bold = bold;
            if (italic !== undefined) op.italic = italic;
            if (wrap !== undefined) op.wrap = wrap;
            if (backgroundColor !== undefined) op.backgroundColor = backgroundColor;
            if (textColor !== undefined) op.textColor = textColor;
            if (raw.numberFormat !== undefined) {
                if (typeof raw.numberFormat !== 'string' || raw.numberFormat.length > 100)
                    return fail('numberFormat — строка до 100 символов');
                op.numberFormat = raw.numberFormat;
            }
            if (raw.horizontalAlignment !== undefined) {
                if (!HORIZONTAL_ALIGNMENTS.includes(raw.horizontalAlignment as HorizontalAlignment))
                    return fail('horizontalAlignment: LEFT, CENTER или RIGHT');
                op.horizontalAlignment = raw.horizontalAlignment as HorizontalAlignment;
            }
            if (Object.keys(op).length === 3)
                return fail('formatRange: не задано ни одного свойства');
            return op;
        }
        case 'conditionalFormat': {
            const condition = raw.condition as { type?: unknown; values?: unknown } | undefined;
            if (!condition || !CONDITION_TYPES.includes(condition.type as ConditionType))
                return fail(`Условие из набора: ${CONDITION_TYPES.join(', ')}`);
            const type = condition.type as ConditionType;
            const values = condition.values ?? [];
            if (
                !Array.isArray(values) ||
                !values.every((v) => typeof v === 'string' && v.length <= 200) ||
                values.length !== CONDITION_ARITY[type]
            )
                return fail(
                    `Условие ${type} требует ${String(CONDITION_ARITY[type])} знач. (строки до 200 символов)`,
                );
            const backgroundColor = color(raw.backgroundColor, 'backgroundColor');
            const textColor = color(raw.textColor, 'textColor');
            if (backgroundColor === undefined && textColor === undefined)
                return fail('conditionalFormat: нужен backgroundColor или textColor');
            const op: SpreadsheetOperation = {
                type: 'conditionalFormat',
                sheet: sheetName(raw.sheet),
                range: a1Range(raw.range),
                condition: { type, values: values as string[] },
            };
            if (backgroundColor !== undefined) op.backgroundColor = backgroundColor;
            if (textColor !== undefined) op.textColor = textColor;
            return op;
        }
        case 'addSheet':
            return { type: 'addSheet', name: sheetName(raw.name) };
        case 'removeSheet':
            return { type: 'removeSheet', name: sheetName(raw.name) };
        case 'renameSheet':
            return {
                type: 'renameSheet',
                name: sheetName(raw.name),
                newName: sheetName(raw.newName, 'Новое имя листа'),
            };
        case 'freeze': {
            const rows = nonNegativeInt(raw.rows, 'rows');
            const columns = nonNegativeInt(raw.columns, 'columns');
            if (rows === undefined && columns === undefined)
                return fail('freeze: задайте rows или columns');
            const op: SpreadsheetOperation = { type: 'freeze', sheet: sheetName(raw.sheet) };
            if (rows !== undefined) op.rows = rows;
            if (columns !== undefined) op.columns = columns;
            return op;
        }
        case 'columnWidth': {
            const start = raw.startColumn;
            const end = raw.endColumn ?? start;
            if (
                typeof start !== 'string' ||
                typeof end !== 'string' ||
                !COLUMN_PATTERN.test(start) ||
                !COLUMN_PATTERN.test(end)
            )
                return fail('Колонки задаются буквами, например A или AB');
            if (columnIndex(end) < columnIndex(start))
                return fail('columnWidth: endColumn раньше startColumn');
            const pixels = raw.pixels;
            if (
                typeof pixels !== 'number' ||
                !Number.isInteger(pixels) ||
                pixels < 20 ||
                pixels > 1000
            )
                return fail('Ширина колонки — от 20 до 1000 пикселей');
            return {
                type: 'columnWidth',
                sheet: sheetName(raw.sheet),
                startColumn: start,
                endColumn: end,
                pixels,
            };
        }
        case 'addChart': {
            if (!CHART_TYPES.includes(raw.chartType as ChartType))
                return fail(`Тип диаграммы из набора: ${CHART_TYPES.join(', ')}`);
            const ranges = raw.dataRanges;
            if (!Array.isArray(ranges) || ranges.length === 0 || ranges.length > 20)
                return fail('Диаграмма требует от 1 до 20 диапазонов данных (dataRanges)');
            const op: SpreadsheetOperation = {
                type: 'addChart',
                sheet: sheetName(raw.sheet),
                chartType: raw.chartType as ChartType,
                dataRanges: ranges.map((r) => a1Range(r, 'Диапазон данных')),
            };
            if (raw.categoryRange !== undefined)
                op.categoryRange = a1Range(raw.categoryRange, 'Диапазон категорий');
            if (raw.title !== undefined) {
                if (typeof raw.title !== 'string' || raw.title.length > 200)
                    return fail('Заголовок диаграммы — строка до 200 символов');
                op.title = raw.title;
            }
            return op;
        }
        default:
            return fail('Неизвестный тип операции над таблицей');
    }
}

/**
 * Типизированная операция над Google-таблицей. Строковое значение всегда остаётся текстом (даже
 * начинающееся с `=`, `+`, `-`, `@`); формула — только `{ formula: "=..." }`.
 */
export const SpreadsheetOperation = {
    of(input: unknown): SpreadsheetOperation {
        return parseOperation(input);
    },
};

export const SpreadsheetOperations = {
    /** Пачка операций одного вызова: не больше 200. */
    batch(inputs: readonly unknown[]): SpreadsheetOperation[] {
        if (inputs.length > MAX_SPREADSHEET_OPERATIONS)
            return fail(
                `Слишком много операций за вызов: ${String(inputs.length)} (максимум ${String(MAX_SPREADSHEET_OPERATIONS)})`,
            );
        return inputs.map((input) => SpreadsheetOperation.of(input));
    },
};
