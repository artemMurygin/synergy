import { SHEET_LAYOUTS, type RowRange } from '../../src/modules/sheets-qa/sheets-qa.config';

/** Лист-источник прайса: где название программы и как делится на блоки. */
export interface SheetSource {
    readonly sheet: string;
    /** Колонки, из которых собирается название программы (код, направление, профиль). */
    readonly nameColumns: readonly string[];
    /** Блоки листа по строкам (колледж / бакалавриат / магистратура). Без блоков весь лист — один блок. */
    readonly blocks?: readonly { readonly name: string; readonly rows: RowRange }[];
}

/**
 * Прайсовые листы ЦП. Первая строка данных берётся из `SHEET_LAYOUTS` (sheets-qa), колонки названий и
 * блоки — из описаний листов `sheets-qa/data/tables/ЦП/*.md`.
 */
export const PRICE_SOURCES: readonly SheetSource[] = [
    { sheet: 'СПО', nameColumns: ['C'] },
    { sheet: 'БАКСПЦ', nameColumns: ['D', 'E'] },
    { sheet: 'МАГ', nameColumns: ['B', 'D', 'E'] },
    {
        sheet: 'АСПОРД',
        nameColumns: ['C'],
        blocks: [
            { name: 'аспирантура', rows: [6, 43] },
            { name: 'ординатура', rows: [44, 60] },
        ],
    },
    {
        sheet: 'МТИ',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'колледж', rows: [5, 18] },
            { name: 'бакалавриат', rows: [19, 112] },
            { name: 'магистратура', rows: [113, 128] },
        ],
    },
    {
        sheet: 'МАП',
        nameColumns: ['D', 'E'],
        blocks: [
            { name: 'колледж', rows: [7, 26] },
            { name: 'бакалавриат', rows: [27, 65] },
            { name: 'магистратура', rows: [66, 79] },
            { name: 'аспирантура', rows: [80, 100] },
        ],
    },
    { sheet: 'ЮФУБГИСПИГ', nameColumns: ['B'] },
];

/** Первая строка данных листа; для листов без описания в SHEET_LAYOUTS — 1. */
export function firstDataRowOf(sheet: string): number {
    return SHEET_LAYOUTS[sheet]?.firstDataRow ?? 1;
}

/** Лист «МБ ПО » с пробелом не учитывается (D11); «МБ ПО» без пробела — учитывается. */
export const EXCLUDED_SHEET_NAMES: ReadonlySet<string> = new Set(['МБ ПО ']);

/** Имя листа в Google-книге, если оно отличается от xlsx-экспорта (в xlsx «/» в именах листов запрещён и вырезается). */
export const GOOGLE_SHEET_NAMES: Readonly<Record<string, string>> = {
    БАКСПЦ: 'БАК/СПЦ',
    АСПОРД: 'АСП/ОРД',
};

export function googleSheetName(name: string): string {
    return GOOGLE_SHEET_NAMES[name.trim()] ?? name;
}
