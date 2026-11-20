import {
    LINK_RELATIONS,
    SHEET_LAYOUTS,
    type LinkRelationRule,
    type RowRange,
} from '../../src/modules/sheets-qa/sheets-qa.config';
import { sameSheet } from './sheet-names';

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
    // C — специальность и код, D — квалификация: у «Дизайн (по отраслям)» несколько квалификаций и строк МБ.
    { sheet: 'СПО', nameColumns: ['C', 'D'] },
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
    const key = Object.keys(SHEET_LAYOUTS).find((name) => sameSheet(name, sheet));
    return (key === undefined ? undefined : SHEET_LAYOUTS[key]?.firstDataRow) ?? 1;
}

/** Лист МБ: колонка названия программы и первая строка данных (для сверки ссылок и поиска по названию, D5). */
export interface MbSheet {
    readonly sheet: string;
    readonly titleColumn: string;
    readonly firstDataRow: number;
}

/** Колонки названий МБ: C у МБ СПО/БАК/МАГ/АСП/МТИ (в МБ БАК «Направление  Профиль: X»), B у МБ МАП. */
export const MB_SHEETS: readonly MbSheet[] = [
    { sheet: 'МБ СПО', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ СПО') },
    { sheet: 'МБ БАК', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ БАК') },
    { sheet: 'МБ МАГ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МАГ') },
    { sheet: 'МБ АСП', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ АСП') },
    { sheet: 'МБ МТИ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МТИ') },
    { sheet: 'МБ МАП', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ МАП') },
    { sheet: 'МБ ЮФУБГИСПИГ', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ ЮФУБГИСПИГ') },
    { sheet: 'МБ квалификация', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ квалификация') },
    // «МБ ПО» без пробела: строки 1-2 — шапка, D — образовательная программа. «МБ ПО » с пробелом не учитывается (D11).
    { sheet: 'МБ ПО', titleColumn: 'D', firstDataRow: 3 },
];

/**
 * Колонки ссылок `LINK_RELATIONS` (sheets-qa) описаны по xlsx от 04.11. В оригинале ЦП на 20.11 у БАК/СПЦ
 * колонки сдвинуты на одну вправо: «Квал» — H, «ПО» — I, «Мобильные блоки» (МБ) — AA.
 */
const CURRENT_LINK_COLUMNS: Readonly<Record<string, string>> = {
    'БАКСПЦ!methodical_base': 'AA',
    'БАКСПЦ!qualification_project': 'H',
    'БАКСПЦ!profession': 'I',
};

/** Правила связей «прайс -> МБ» для живой книги ЦП: `LINK_RELATIONS` с поправкой колонок. */
export const PRICE_LINK_RULES: readonly LinkRelationRule[] = LINK_RELATIONS.map((rule) => {
    const column = CURRENT_LINK_COLUMNS[`${rule.sheet}!${rule.relation}`];
    return column === undefined ? rule : { ...rule, column };
});

/** Лист «МБ ПО » с пробелом не учитывается (D11); «МБ ПО» без пробела — учитывается. */
export const EXCLUDED_SHEET_NAMES: ReadonlySet<string> = new Set(['МБ ПО ']);

/** Имя листа в Google-книге, если оно отличается от xlsx-экспорта (в xlsx «/» в именах листов запрещён и вырезается). */
export const GOOGLE_SHEET_NAMES: Readonly<Record<string, string>> = {
    БАКСПЦ: 'БАК/СПЦ',
    АСПОРД: 'АСП/ОРД',
    ЮФУБГИСПИГ: 'ЮФУ/БГИ/СПИГ',
    'МБ ЮФУБГИСПИГ': 'МБ ЮФУ/БГИ/СПИГ',
    ЕГЭОГЭ: 'ЕГЭ/ОГЭ',
};

export function googleSheetName(name: string): string {
    return GOOGLE_SHEET_NAMES[name.trim()] ?? name;
}
