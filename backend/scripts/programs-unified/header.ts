/** Строка словаря полей (D2): агент предлагает, оркестратор сливает. */
export interface DictionaryField {
    readonly id: string;
    readonly group: string;
    /** Подзаголовок (строка подгруппы шапки); пустая строка, если нет. */
    readonly subgroup: string;
    /** Заголовок для человека (строка заголовков шапки). */
    readonly title: string;
    readonly meaning: string;
    readonly type: string;
    readonly source: string;
    readonly example: string;
}

/**
 * Строки целевого листа сводной таблицы (1-based). Строка 1 — подпись «в какую сущность и поле БД уходит колонка»
 * (схема B, `openspec/explore/catalog-schema-b-mapping.md`), её ведут руками; инструменты её не пишут и не читают.
 * Шапка — четыре строки под ней: группа, подгруппа, заголовок, ID поля. Данные — со следующей строки.
 */
export const SHEET_ROWS = {
    entityRow: 1,
    groupRow: 2,
    subgroupRow: 3,
    titleRow: 4,
    idRow: 5,
    firstDataRow: 6,
} as const;

/** 0-based индекс первой строки шапки на листе: `Header.rows[i]` пишется в строку листа `HEADER_OFFSET + i + 1`. */
export const HEADER_OFFSET = SHEET_ROWS.groupRow - 1;

export interface LayoutColumn {
    readonly id: string;
    readonly group: string;
}

export interface HeaderMerge {
    /** 0-based индекс строки внутри шапки (0 — группа, 1 — подгруппа); строка листа — `HEADER_OFFSET + row + 1`. */
    readonly row: number;
    readonly startColumn: number;
    /** Включительно. */
    readonly endColumn: number;
}

export interface Header {
    /** Четыре строки: группа, подгруппа, заголовок, ID поля (на листе — строки `SHEET_ROWS.groupRow`…`SHEET_ROWS.idRow`). */
    readonly rows: string[][];
    readonly merges: HeaderMerge[];
}

export const SERVICE_GROUP = 'Служебные';

/**
 * Вставляет новые поля в конец своей группы; новая группа — в конец таблицы, но перед служебной группой
 * (`Служебные` всегда последняя). Существующие колонки не двигаются относительно друг друга.
 */
export function insertFields(layout: readonly LayoutColumn[], fields: readonly DictionaryField[]): LayoutColumn[] {
    const result = [...layout];
    const present = new Set(result.map((c) => c.id));
    for (const field of fields) {
        if (present.has(field.id)) continue;
        present.add(field.id);
        let last = -1;
        result.forEach((c, i) => {
            if (c.group === field.group) last = i;
        });
        const column = { id: field.id, group: field.group };
        const service = field.group === SERVICE_GROUP ? -1 : result.findIndex((c) => c.group === SERVICE_GROUP);
        if (last !== -1) result.splice(last + 1, 0, column);
        else if (service !== -1) result.splice(service, 0, column);
        else result.push(column);
    }
    return result;
}

function mergeRuns(row: readonly string[], rowIndex: number, groupKeys: readonly string[]): HeaderMerge[] {
    const merges: HeaderMerge[] = [];
    let start = 0;
    for (let i = 1; i <= row.length; i++) {
        if (i < row.length && groupKeys[i] === groupKeys[start]) continue;
        if (i - 1 > start) merges.push({ row: rowIndex, startColumn: start, endColumn: i - 1 });
        start = i;
    }
    return merges;
}

/** Генерирует четыре строки шапки и объединения ячеек (D2). Служебные колонки идут после групп. */
export function buildHeader(
    layout: readonly LayoutColumn[],
    dictionary: readonly DictionaryField[],
    serviceColumns: readonly string[] = [],
): Header {
    const byId = new Map(dictionary.map((f) => [f.id, f]));
    const groupRow: string[] = [];
    const subgroupRow: string[] = [];
    const titleRow: string[] = [];
    const idRow: string[] = [];
    const groupKeys: string[] = [];
    const subKeys: string[] = [];

    layout.forEach((column, i) => {
        const field = byId.get(column.id);
        if (!field) throw new Error(`Поля ${column.id} нет в словаре: сначала словарь, потом шапка (D2)`);
        const first = i === 0 || layout[i - 1].group !== column.group;
        groupRow.push(first ? column.group : '');
        groupKeys.push(column.group);
        const sameSub = !first && byId.get(layout[i - 1].id)?.subgroup === field.subgroup;
        subgroupRow.push(sameSub ? '' : field.subgroup);
        subKeys.push(`${column.group}\u0000${field.subgroup}`);
        titleRow.push(field.title);
        idRow.push(field.id);
    });

    serviceColumns.forEach((name, i) => {
        groupRow.push(i === 0 ? SERVICE_GROUP : '');
        groupKeys.push(SERVICE_GROUP);
        subgroupRow.push('');
        subKeys.push(`${SERVICE_GROUP}\u0000${name}`);
        titleRow.push(name);
        idRow.push(name);
    });

    const merges = [
        ...mergeRuns(groupRow, 0, groupKeys),
        // подгруппа объединяется только при непустом подзаголовке
        ...mergeRuns(subgroupRow, 1, subKeys).filter((m) => subgroupRow[m.startColumn] !== ''),
    ];
    return { rows: [groupRow, subgroupRow, titleRow, idRow], merges };
}

/**
 * Разбивает объединения по границе закреплённых колонок: Sheets API не объединяет закреплённые и незакреплённые
 * колонки (`You can't merge frozen and non-frozen columns`). Куски из одной ячейки не объединяются.
 * `frozenColumnCount` — число закреплённых колонок (граница между `frozenColumnCount - 1` и `frozenColumnCount`).
 */
export function splitMergesAtFrozen(merges: readonly HeaderMerge[], frozenColumnCount: number): HeaderMerge[] {
    if (frozenColumnCount <= 0) return [...merges];
    return merges.flatMap((m) => {
        if (m.startColumn >= frozenColumnCount || m.endColumn < frozenColumnCount) return [m];
        return [
            { ...m, endColumn: frozenColumnCount - 1 },
            { ...m, startColumn: frozenColumnCount },
        ].filter((part) => part.endColumn > part.startColumn);
    });
}

/** Операции над живым листом шапки: вставка колонок и запись строк шапки (под строкой-подписью) с объединениями. */
export interface HeaderGateway {
    /**
     * Вставляет `count` пустых колонок перед колонкой `index` (0-based): данные правее сдвигаются. Вставка внутри
     * закреплённой зоны увеличивает число закреплённых колонок на `count`.
     */
    insertColumns(sheet: string, index: number, count: number): Promise<void>;
    /** Записывает строки шапки со строки `SHEET_ROWS.groupRow` (строку-подпись не трогает) и пересоздаёт объединения (не через границу закреплённых колонок). */
    writeHeader(sheet: string, header: Header): Promise<void>;
}

/**
 * Вставка новых полей в живой лист (D2): для каждого поля сначала вставляется колонка в конец его группы
 * (данные сдвигаются вместе с колонками), затем шапка записывается целиком по новой раскладке.
 */
export async function applyFieldInsertion(
    gateway: HeaderGateway,
    sheet: string,
    layout: readonly LayoutColumn[],
    newFields: readonly DictionaryField[],
    dictionary: readonly DictionaryField[],
    serviceColumns: readonly string[] = [],
): Promise<LayoutColumn[]> {
    let current = [...layout];
    for (const field of newFields) {
        if (current.some((c) => c.id === field.id)) continue;
        const next = insertFields(current, [field]);
        await gateway.insertColumns(sheet, next.findIndex((c) => c.id === field.id), 1);
        current = next;
    }
    const all = [...dictionary, ...newFields.filter((f) => !dictionary.some((d) => d.id === f.id))];
    await gateway.writeHeader(sheet, buildHeader(current, all, serviceColumns));
    return current;
}
