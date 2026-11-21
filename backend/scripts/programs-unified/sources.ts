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
    /** Колонка факультета в строке программы (у МАП — A): заполняет `faculty` манифеста вместо заголовка выше. */
    readonly facultyColumn?: string;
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
        facultyColumn: 'A',
        blocks: [
            { name: 'колледж', rows: [7, 26] },
            { name: 'бакалавриат', rows: [27, 65] },
            { name: 'магистратура', rows: [66, 79] },
            { name: 'аспирантура', rows: [80, 100] },
        ],
    },
    // Вузы-партнёры: блок = вуз и уровень по заголовкам листа (строки 1, 35, 48, 75 — вуз; 2, 24, 36, 49, 69, 76, 85 — уровень).
    {
        sheet: 'ЮФУБГИСПИГ',
        // C — название программы (у ЮФУ отличается от направления в B; у БГИ, СПИГ, ВИВТ B и C объединены)
        nameColumns: ['C'],
        blocks: [
            { name: 'БГИ · колледж', rows: [1, 23] },
            { name: 'БГИ · бакалавриат', rows: [24, 34] },
            { name: 'СПИГ · бакалавриат', rows: [35, 47] },
            { name: 'ЮФУ · бакалавриат', rows: [48, 68] },
            { name: 'ЮФУ · магистратура', rows: [69, 74] },
            { name: 'ВИВТ · колледж', rows: [75, 84] },
            { name: 'ВИВТ · бакалавриат', rows: [85, 130] },
        ],
    },
    // Филиалы: блок = филиал и уровень по заголовкам (строки 3–4, 15, 21–22, 34, 39, 49, 61, 68, 75, 82).
    {
        sheet: 'Филиалы',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'Омский филиал · колледж', rows: [3, 14] },
            { name: 'Омский филиал · бакалавриат', rows: [15, 20] },
            { name: 'Карачаево-Черкесский филиал · высшее образование', rows: [21, 33] },
            { name: 'Карачаево-Черкесский филиал · аспирантура', rows: [34, 38] },
            { name: 'Цифровой колледж Якутск · колледж', rows: [39, 48] },
            { name: 'Колледж цифровых профессий Мурманск · колледж', rows: [49, 60] },
            { name: 'Академия Синергия Барнаул · колледж', rows: [61, 67] },
            { name: 'Академия Синергия Воронеж · колледж', rows: [68, 74] },
            { name: 'Академия Синергия Самара · колледж', rows: [75, 81] },
            { name: 'Академия Синергия Челябинск · колледж', rows: [82, 120] },
        ],
    },
    // Дубайский филиал: B — код, C — направление, D — профиль; MBA и доп. образование — вне справочника уровней.
    {
        sheet: 'Дубай',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'бакалавриат', rows: [3, 15] },
            { name: 'магистратура', rows: [16, 27] },
            { name: 'MBA', rows: [28, 32] },
            { name: 'дополнительное образование', rows: [33, 60] },
        ],
    },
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

/** Колонки названий МБ: C у МБ СПО/БАК/МАГ/АСП/МТИ/ЮФУБГИСПИГ (в МБ БАК «Направление  Профиль: X»), B у МБ МАП. */
export const MB_SHEETS: readonly MbSheet[] = [
    { sheet: 'МБ СПО', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ СПО') },
    { sheet: 'МБ БАК', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ БАК') },
    { sheet: 'МБ МАГ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МАГ') },
    { sheet: 'МБ АСП', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ АСП') },
    { sheet: 'МБ МТИ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МТИ') },
    { sheet: 'МБ МАП', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ МАП') },
    // в оригинале на 20.11: A — «ЦП», B — вуз и уровень («БГИ СПО»), C — название программы
    { sheet: 'МБ ЮФУБГИСПИГ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ ЮФУБГИСПИГ') },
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
