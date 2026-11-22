import { SERVICE_GROUP, SHEET_ROWS, type DictionaryField, type LayoutColumn } from './header';
import { BATCH_COLUMN, STATUS_COLUMN, type SheetGrid } from './sheet-merge';
import { columnLetter } from './types';

/** Сводная таблица «Копия ЦП (NEW)»: листы, строка-подпись, строка ID полей, первая строка данных (`SHEET_ROWS`). */
export const SUMMARY = {
    spreadsheetId: '1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q',
    programsSheet: 'Программы (новая шапка)',
    dictionarySheet: 'Словарь полей',
    originSheet: 'Происхождение',
    idFieldId: 'program.id',
    entityRow: SHEET_ROWS.entityRow,
    headerIdRow: SHEET_ROWS.idRow,
    firstDataRow: SHEET_ROWS.firstDataRow,
} as const;

/** Пачка строк дизайна, перенесённых экспертом до инструментов. */
export const DESIGN_BATCH = 'design-expert';

/** Служебные поля в конце листа (D7): пачка и статус проверки. */
export const SERVICE_FIELDS: readonly DictionaryField[] = [
    {
        id: BATCH_COLUMN,
        group: SERVICE_GROUP,
        subgroup: '',
        title: 'Пачка',
        meaning: 'Пачка заполнения, из которой пришла строка (D7); design-expert — 50 строк дизайна от эксперта',
        type: 'текст',
        source: '— (ставит шаг слияния)',
        example: '01-spo',
    },
    {
        id: STATUS_COLUMN,
        group: SERVICE_GROUP,
        subgroup: '',
        title: 'Статус проверки',
        meaning: 'Статус проверки строки экспертом (D7, D10): черновик -> проверено экспертом',
        type: 'справочник',
        source: '— (ставит шаг слияния, меняет эксперт)',
        example: 'черновик | проверено экспертом',
    },
];

/** Колонка листа по шапке: ID поля (`SHEET_ROWS.idRow`), группа и подгруппа (с протяжкой), заголовок. */
export interface HeaderColumn {
    readonly index: number;
    readonly column: string;
    readonly id: string;
    readonly group: string;
    readonly subgroup: string;
    readonly title: string;
}

const cellValue = (grid: SheetGrid, row: number, col: number): string => grid.rows[row - 1]?.[col]?.value ?? '';

/**
 * Колонки шапки листа. Группа протягивается вправо до следующего непустого значения строки групп,
 * подгруппа — внутри группы до следующего непустого значения строки подгрупп (объединённые ячейки отдают значение
 * только в первой ячейке).
 */
export function headerColumns(grid: SheetGrid, idRow: number = SUMMARY.headerIdRow): HeaderColumn[] {
    const ids = grid.rows[idRow - 1] ?? [];
    let width = ids.length;
    while (width > 0 && ids[width - 1].value === '') width--;
    const columns: HeaderColumn[] = [];
    let group = '';
    let subgroup = '';
    for (let c = 0; c < width; c++) {
        const groupCell = cellValue(grid, SHEET_ROWS.groupRow, c).trim();
        if (groupCell !== '') {
            group = groupCell;
            subgroup = '';
        }
        const subCell = cellValue(grid, SHEET_ROWS.subgroupRow, c).trim();
        if (subCell !== '') subgroup = subCell;
        columns.push({ index: c, column: columnLetter(c), id: ids[c].value.trim(), group, subgroup, title: cellValue(grid, SHEET_ROWS.titleRow, c) });
    }
    return columns;
}

/** Раскладка и словарь для `buildHeader`/`applyFieldInsertion`, восстановленные из живой шапки. */
export function layoutOf(columns: readonly HeaderColumn[]): { layout: LayoutColumn[]; dictionary: DictionaryField[] } {
    return {
        layout: columns.map((c) => ({ id: c.id, group: c.group })),
        dictionary: columns.map((c) => ({
            id: c.id,
            group: c.group,
            subgroup: c.subgroup,
            title: c.title,
            meaning: '',
            type: '',
            source: '',
            example: '',
        })),
    };
}

/** Колонки листа «Словарь полей» (A:O). */
export const DICTIONARY_COLUMNS = [
    'ID поля',
    'Колонка (новый лист)',
    'Колонка (Лист2)',
    'Группа',
    'База',
    'Название в шапке (стр. 3)',
    'Исходный заголовок',
    'Смысл (черновик — проверить)',
    'Тип',
    'Значения в данных',
    'Заполнено из 50',
    'Где заполнено (вуз, уровень)',
    'Источник в первоисточниках',
    'Целевая сущность (черновик)',
    'Вопросы эксперту',
    // change programs-unified-table-extras (D12): лист сводной таблицы, к шапке которого относится строка; пусто — лист программ
    'Целевой лист',
] as const;

/** Индекс колонки «Целевой лист» в словаре. */
export const DICTIONARY_TARGET_COLUMN = DICTIONARY_COLUMNS.indexOf('Целевой лист');

/** Строка словаря для нового поля (D2). */
export function dictionaryRow(field: DictionaryField, column: string, target = '', targetSheet = ''): string[] {
    const row = [field.id, column, '—', field.group, field.subgroup, field.title, '—', field.meaning, field.type, field.example, '', '', field.source, target, ''];
    return targetSheet === '' ? row : [...row, targetSheet];
}

/** Строка словаря относится к листу `sheet`: колонка «Целевой лист» равна ему (пусто — лист программ). */
export function isDictionaryRowOf(cells: readonly string[], sheet: string): boolean {
    const target = (cells[DICTIONARY_TARGET_COLUMN] ?? '').trim();
    return target === '' ? sheet === SUMMARY.programsSheet : target === sheet;
}

/** Поле для агентов извлечения (`fields.json`). */
export interface FieldInfo {
    readonly id: string;
    readonly column: string;
    readonly group: string;
    readonly subgroup: string;
    readonly title: string;
    readonly meaning: string;
    readonly type: string;
    /** `number` — валидатор сверяет цифры, `text` — подстроку (D6). */
    readonly kind: 'number' | 'text';
    readonly values: string;
    readonly source: string;
    readonly questions: string;
}

export function fieldKind(type: string): 'number' | 'text' {
    return /деньги|^число/i.test(type.trim()) ? 'number' : 'text';
}

/** Поля по строке ID шапки листа, дополненные смыслом, типом, значениями и источниками из словаря. */
export function fieldsOf(programs: SheetGrid, dictionary: SheetGrid, sheet: string = SUMMARY.programsSheet): FieldInfo[] {
    const byId = new Map<string, readonly string[]>();
    for (const row of dictionary.rows.slice(1)) {
        const cells = row.map((c) => c.value);
        if (cells[0] && isDictionaryRowOf(cells, sheet)) byId.set(cells[0].trim(), cells);
    }
    return headerColumns(programs).map((c) => {
        const d = byId.get(c.id) ?? [];
        const type = d[8] ?? '';
        return {
            id: c.id,
            column: c.column,
            group: c.group,
            subgroup: c.subgroup,
            title: c.title,
            meaning: d[7] ?? '',
            type,
            kind: fieldKind(type),
            values: d[9] ?? '',
            source: d[12] ?? '',
            questions: d[14] ?? '',
        };
    });
}

/** Номера `<префикс>-NNNN` (по умолчанию `ПРГ`) в колонке ID: следующий свободный — после максимального. */
export function maxProgramNumber(grid: SheetGrid, idColumn = 0, firstDataRow: number = SUMMARY.firstDataRow, prefix = 'ПРГ'): number {
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    let max = 0;
    for (let r = firstDataRow - 1; r < grid.rows.length; r++) {
        const match = pattern.exec(grid.rows[r]?.[idColumn]?.value.trim() ?? '');
        if (match) max = Math.max(max, Number(match[1]));
    }
    return max;
}

export function programId(n: number, prefix = 'ПРГ'): string {
    return `${prefix}-${String(n).padStart(4, '0')}`;
}
