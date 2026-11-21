/**
 * Реестр листов книг-источников (`raw-data-liks-list.json`, D0) — лист «Реестр листов» сводной таблицы:
 * по строке на лист каждой книги (и скрытый), тип, краткое описание, пачка, статус переноса, число программ.
 * Колонки «Переносить?» и «Комментарий» ведёт пользователь: при обновлении значение сохраняется по ключу
 * книга + gid, если оно отличается от последнего предзаполнения (скрытые колонки `_авто: …`).
 *
 *   npm run programs:unified -- registry [--dry-run]
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TokenProvider } from './google-auth';
import { REGISTRY_PLAN, type PlanEntry, type SheetType } from './registry-plan';
import type { SheetGrid } from './sheet-merge';
import { sameSheet } from './sheet-names';
import { EXCLUDED_SHEET_NAMES } from './sources';

export const REGISTRY_SHEET = 'Реестр листов';

export const STATUSES = {
    transferred: 'Перенесено',
    inProgress: 'В работе',
    remaining: 'Осталось (этот change)',
    secondRun: 'Второй прогон (1б)',
    skipped: 'Не переносим',
    hidden: 'Не переносим (скрытый)',
    excluded: 'Не переносим (МБ ПО с пробелом)',
    undecided: 'Не решено',
} as const;
export type RegistryStatus = (typeof STATUSES)[keyof typeof STATUSES];

export const TRANSFER_OPTIONS = ['Да', 'Нет', 'Не решено'] as const;
export type TransferChoice = (typeof TRANSFER_OPTIONS)[number];

/** Колонки листа; последние две скрыты — последнее предзаполнение пользовательских колонок. */
export const REGISTRY_COLUMNS = [
    'Книга',
    'Лист',
    'gid',
    'Скрытый',
    'Тип',
    'Краткое описание содержимого',
    'Строк данных (≈)',
    'Программ в манифесте',
    'Пачка',
    'Статус переноса',
    'Перенесено программ',
    'Переносить?',
    'Комментарий',
    '_авто: Переносить?',
    '_авто: Комментарий',
] as const;
const COL = Object.fromEntries(REGISTRY_COLUMNS.map((name, i) => [name, i])) as Record<(typeof REGISTRY_COLUMNS)[number], number>;

/** Лист книги-источника: метаданные Sheets API и значения (для числа строк и автоописания). */
export interface SourceSheet {
    readonly title: string;
    readonly gid: number;
    readonly hidden: boolean;
    readonly index: number;
    readonly values: readonly (readonly string[])[];
}

export interface SourceBook {
    /** Название книги — ключ в `raw-data-liks-list.json`. */
    readonly name: string;
    readonly spreadsheetId: string;
    readonly sheets: readonly SourceSheet[];
}

/** Состояние пачки по её файлам в `data/unified/batches/<пачка>/`. */
export interface BatchState {
    readonly id: string;
    /** Лист-источник из `manifest.json`. */
    readonly sheet?: string;
    readonly manifestPrograms?: number;
    /** `merge.json` без `dryRun` — пачка слита в сводную таблицу. */
    readonly merged: boolean;
    /** Агенты уже работали (есть `chunk-*.output.json`) или подготовлена шапка (`fields.json`). */
    readonly inProgress: boolean;
    /** Есть ответы агентов извлечения (`chunk-*.output.json`): у пачек 1б подготовка входов (dry-run) работой не считается. */
    readonly extracted?: boolean;
    /** Перенесено программ: `coverage.json` (transferred) или `merge.json` (assigned). */
    readonly transferred?: number;
}

export interface RegistryRow {
    readonly book: string;
    readonly title: string;
    readonly gid: number;
    readonly url: string;
    readonly hidden: boolean;
    readonly type: SheetType;
    readonly description: string;
    readonly dataRows: number;
    readonly manifestPrograms?: number;
    readonly batch?: string;
    readonly status: RegistryStatus;
    readonly transferred?: number;
    readonly transfer: string;
    readonly comment: string;
    /** Предзаполнение этого прогона — пишется в скрытые колонки. */
    readonly autoTransfer: string;
    readonly autoComment: string;
}

async function readJson(file: string): Promise<any> {
    return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : undefined;
}

export async function readBatchStates(batchesDir: string): Promise<Map<string, BatchState>> {
    const states = new Map<string, BatchState>();
    if (!existsSync(batchesDir)) return states;
    for (const entry of await readdir(batchesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = join(batchesDir, entry.name);
        const files = await readdir(dir);
        const manifest = await readJson(join(dir, 'manifest.json'));
        const merge = await readJson(join(dir, 'merge.json'));
        const coverage = await readJson(join(dir, 'coverage.json'));
        const merged = merge !== undefined && merge.dryRun === false;
        const extracted = files.some((f) => /^chunk-\d+\.output\.json$/.test(f));
        const transferred = !merged
            ? undefined
            : Array.isArray(coverage?.transferred)
              ? coverage.transferred.length
              : Array.isArray(merge?.assigned)
                ? merge.assigned.length
                : undefined;
        states.set(entry.name, {
            id: entry.name,
            ...(typeof manifest?.sheet === 'string' ? { sheet: manifest.sheet } : {}),
            ...(Array.isArray(manifest?.programs) ? { manifestPrograms: manifest.programs.length } : {}),
            merged,
            inProgress: extracted || files.includes('fields.json'),
            extracted,
            ...(transferred === undefined ? {} : { transferred }),
        });
    }
    return states;
}

/** Статус переноса листа (D11: скрытые и «МБ ПО » не учитываются; пачка — по её файлам; 1б — по плану). */
export function statusOf(sheet: { readonly title: string; readonly hidden: boolean }, plan: PlanEntry | undefined, batches: ReadonlyMap<string, BatchState>): RegistryStatus {
    if (sheet.hidden) return STATUSES.hidden;
    if (EXCLUDED_SHEET_NAMES.has(sheet.title)) return STATUSES.excluded;
    if (plan?.scope === 'skip') return STATUSES.skipped;
    if (plan?.batch) {
        const state = batches.get(plan.batch);
        if (state?.merged) return STATUSES.transferred;
        // пачка второго прогона: header и extract-input (dry-run) — ещё не работа, «В работе» — когда есть ответы агентов
        if (plan.scope === '1b') return state?.extracted ? STATUSES.inProgress : STATUSES.secondRun;
        if (state?.inProgress) return STATUSES.inProgress;
        return STATUSES.remaining;
    }
    if (plan?.scope === '1b') return STATUSES.secondRun;
    return STATUSES.undecided;
}

export function defaultTransfer(status: RegistryStatus): TransferChoice {
    if (status === STATUSES.hidden || status === STATUSES.excluded || status === STATUSES.skipped) return 'Нет';
    if (status === STATUSES.undecided) return 'Не решено';
    return 'Да';
}

/** Тип и описание листа без записи в плане: по имени и первым непустым ячейкам. */
export function autoDescribe(sheet: SourceSheet): { type: SheetType; description: string } {
    const cells = sheet.values.flat().map((c) => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const head = cells.slice(0, 3).join(' | ');
    const description = cells.length === 0 ? 'Пустой лист.' : `Нет в плане реестра. Начало листа: «${head.length > 160 ? `${head.slice(0, 157)}...` : head}»`;
    return { type: /^МБ\s/.test(sheet.title) ? 'МБ (описания)' : 'прочее', description };
}

export function dataRowsOf(values: readonly (readonly string[])[]): number {
    return values.filter((row) => row.some((c) => String(c).trim() !== '')).length;
}

export function sheetUrl(spreadsheetId: string, gid: number): string {
    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${gid}`;
}

export interface RegistryBuild {
    readonly rows: RegistryRow[];
    /** Записи плана, листа которых больше нет в книге, и листы, переименованные после составления плана. */
    readonly warnings: string[];
}

/** Строки реестра в порядке книг из списка и листов в книге; пользовательские колонки — предзаполнение. */
export function buildRegistryRows(
    books: readonly SourceBook[],
    batches: ReadonlyMap<string, BatchState>,
    plan: Readonly<Record<string, Readonly<Record<number, PlanEntry>>>> = REGISTRY_PLAN,
): RegistryBuild {
    const rows: RegistryRow[] = [];
    const warnings: string[] = [];
    for (const book of books) {
        const bookPlan = plan[book.name] ?? {};
        const gids = new Set(book.sheets.map((s) => s.gid));
        for (const [gid, entry] of Object.entries(bookPlan)) {
            if (!gids.has(Number(gid))) warnings.push(`${book.name}: листа «${entry.title}» (gid ${gid}) из плана нет в книге`);
        }
        for (const sheet of [...book.sheets].sort((a, b) => a.index - b.index)) {
            const entry = bookPlan[sheet.gid];
            if (entry && entry.title !== sheet.title) warnings.push(`${book.name}: лист gid ${sheet.gid} в плане «${entry.title}», в книге «${sheet.title}»`);
            if (!entry) warnings.push(`${book.name}: лист «${sheet.title}» (gid ${sheet.gid}) не описан в плане — статус «Не решено»`);
            const { type, description } = entry ?? autoDescribe(sheet);
            const status = statusOf(sheet, entry, batches);
            const state = entry?.batch ? batches.get(entry.batch) : undefined;
            // программы — только у листа-источника пачки (у МБ-листов пачки их нет)
            const isBatchSource = state?.sheet !== undefined && sameSheet(state.sheet, sheet.title);
            const transfer = defaultTransfer(status);
            const comment = entry?.comment ?? '';
            rows.push({
                book: book.name,
                title: sheet.title,
                gid: sheet.gid,
                url: sheetUrl(book.spreadsheetId, sheet.gid),
                hidden: sheet.hidden,
                type,
                description,
                dataRows: dataRowsOf(sheet.values),
                ...(isBatchSource && state.manifestPrograms !== undefined ? { manifestPrograms: state.manifestPrograms } : {}),
                ...(entry?.batch ? { batch: entry.batch } : {}),
                status,
                ...(isBatchSource && status === STATUSES.transferred && state.transferred !== undefined ? { transferred: state.transferred } : {}),
                transfer,
                comment,
                autoTransfer: transfer,
                autoComment: comment,
            });
        }
    }
    return { rows, warnings };
}

export interface UserColumns {
    readonly transfer: string;
    readonly comment: string;
    readonly autoTransfer: string;
    readonly autoComment: string;
}

const keyOf = (book: string, gid: number | string): string => `${book}\u0000${String(gid).trim()}`;

/** Пользовательские колонки текущего листа «Реестр листов» по ключу книга + gid (шапка — строка 1). */
export function existingUserColumns(grid: SheetGrid): Map<string, UserColumns> {
    const result = new Map<string, UserColumns>();
    const [header, ...rows] = grid.rows;
    if (!header) return result;
    const index = (name: string): number => header.findIndex((c) => c.value.trim() === name);
    const [book, gid, transfer, comment, autoTransfer, autoComment] = ['Книга', 'gid', 'Переносить?', 'Комментарий', '_авто: Переносить?', '_авто: Комментарий'].map(index);
    if (book < 0 || gid < 0) return result;
    const at = (row: readonly { value: string }[], i: number): string => (i < 0 ? '' : (row[i]?.value ?? ''));
    for (const row of rows) {
        if (!at(row, book) || !at(row, gid)) continue;
        result.set(keyOf(at(row, book), at(row, gid)), {
            transfer: at(row, transfer),
            comment: at(row, comment),
            autoTransfer: at(row, autoTransfer),
            autoComment: at(row, autoComment),
        });
    }
    return result;
}

/**
 * Сохраняет правки пользователя: значение, которое отличается от последнего предзаполнения, остаётся как есть;
 * совпадающее с ним (пользователь не трогал) заменяется новым предзаполнением.
 */
export function applyUserColumns(rows: readonly RegistryRow[], existing: ReadonlyMap<string, UserColumns>): RegistryRow[] {
    return rows.map((row) => {
        const old = existing.get(keyOf(row.book, row.gid));
        if (!old) return row;
        return {
            ...row,
            transfer: old.transfer !== old.autoTransfer ? old.transfer : row.autoTransfer,
            comment: old.comment !== old.autoComment ? old.comment : row.autoComment,
        };
    });
}

export function countByStatus(rows: readonly RegistryRow[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
    return counts;
}

// ---------- запись листа (Sheets API batchUpdate) ----------

interface Cell {
    userEnteredValue?: { stringValue: string } | { numberValue: number } | { formulaValue: string };
    textFormatRuns?: { startIndex: number; format: { link: { uri: string } } }[];
    userEnteredFormat?: Record<string, unknown>;
}

const str = (value: string): Cell => (value === '' ? {} : { userEnteredValue: { stringValue: value } });
const num = (value: number | undefined): Cell => (value === undefined ? {} : { userEnteredValue: { numberValue: value } });
const formula = (value: string): Cell => ({ userEnteredValue: { formulaValue: value } });
const bold = (cell: Cell): Cell => ({ ...cell, userEnteredFormat: { textFormat: { bold: true } } });

function rowCells(row: RegistryRow): Cell[] {
    return [
        str(row.book),
        { ...str(row.title), textFormatRuns: [{ startIndex: 0, format: { link: { uri: row.url } } }] },
        str(String(row.gid)),
        str(row.hidden ? 'да' : 'нет'),
        str(row.type),
        str(row.description),
        num(row.dataRows),
        num(row.manifestPrograms),
        str(row.batch ?? ''),
        str(row.status),
        num(row.transferred),
        str(row.transfer),
        str(row.comment),
        str(row.autoTransfer),
        str(row.autoComment),
    ];
}

/** Разделитель аргументов формул: Sheets API разбирает формулы по локали таблицы (ru_RU — `;`). */
export type ArgSeparator = ',' | ';';

export function argSeparatorOf(locale: string | undefined): ArgSeparator {
    return locale === undefined || /^(en|ja|zh|ko|th|he|iw)(_|$)/.test(locale) ? ',' : ';';
}

/** Колонка начала блока сводки (Q): справа от данных через пустую колонку. */
export const SUMMARY_COLUMN = REGISTRY_COLUMNS.length + 1;
const SUMMARY_WIDTH = 7;
const letter = (index: number): string => String.fromCharCode(65 + index);

/** Блок сводки: формулы по колонкам данных, чтобы правки «Переносить?» сразу пересчитывались. */
export function summaryBlock(books: readonly string[], updatedAt: string, sep: ArgSeparator = ','): Cell[][] {
    const st = letter(COL['Статус переноса']);
    const tr = letter(COL['Переносить?']);
    const countStatus = (value: string): Cell => formula(`=COUNTIF(${st}2:${st}${sep}"${value}")`);
    const lines: Cell[][] = [
        [bold(str('Сводка'))],
        [str('Листов всего'), formula(`=COUNTA(${letter(COL.gid)}2:${letter(COL.gid)})`)],
        [str(STATUSES.transferred), countStatus(STATUSES.transferred)],
        [str(STATUSES.inProgress), countStatus(STATUSES.inProgress)],
        [str(STATUSES.remaining), countStatus(STATUSES.remaining)],
        [str(STATUSES.secondRun), countStatus(STATUSES.secondRun)],
        [str('Не переносим'), countStatus('Не переносим*')],
        [str(STATUSES.undecided), countStatus(STATUSES.undecided)],
        [str('Программ перенесено'), formula(`=SUM(${letter(COL['Перенесено программ'])}2:${letter(COL['Перенесено программ'])})`)],
        [],
        ...TRANSFER_OPTIONS.map((o) => [str(`Переносить? = ${o}`), formula(`=COUNTIF(${tr}2:${tr}${sep}"${o}")`)]),
        [],
        ['Книга', 'Листов', 'Перенесено', 'В работе / осталось', '1б', 'Не переносим', 'Не решено'].map((h) => bold(str(h))),
    ];
    const bookCol = letter(COL['Книга']);
    const first = lines.length + 1;
    books.forEach((book, i) => {
        const self = `$${letter(SUMMARY_COLUMN)}${first + i}`;
        const by = (cond: string): Cell => formula(`=COUNTIFS($${bookCol}$2:$${bookCol}${sep}${self}${sep}$${st}$2:$${st}${sep}"${cond}")`);
        lines.push([
            str(book),
            formula(`=COUNTIF($${bookCol}$2:$${bookCol}${sep}${self})`),
            by(STATUSES.transferred),
            formula(`=COUNTIFS($${bookCol}$2:$${bookCol}${sep}${self}${sep}$${st}$2:$${st}${sep}"${STATUSES.inProgress}")+COUNTIFS($${bookCol}$2:$${bookCol}${sep}${self}${sep}$${st}$2:$${st}${sep}"${STATUSES.remaining}")`),
            by(STATUSES.secondRun),
            by('Не переносим*'),
            by(STATUSES.undecided),
        ]);
    });
    lines.push([], [str(`Обновлено ${updatedAt}: npm run programs:unified -- registry (из backend/)`)]);
    return lines;
}

const rgb = (hex: string): { red: number; green: number; blue: number } => ({
    red: parseInt(hex.slice(1, 3), 16) / 255,
    green: parseInt(hex.slice(3, 5), 16) / 255,
    blue: parseInt(hex.slice(5, 7), 16) / 255,
});

const STATUS_COLORS: readonly { type: 'TEXT_EQ' | 'TEXT_STARTS_WITH'; value: string; color: string }[] = [
    { type: 'TEXT_EQ', value: STATUSES.transferred, color: '#d9ead3' },
    { type: 'TEXT_EQ', value: STATUSES.inProgress, color: '#fff2cc' },
    { type: 'TEXT_STARTS_WITH', value: 'Осталось', color: '#fff2cc' },
    { type: 'TEXT_EQ', value: STATUSES.secondRun, color: '#cfe2f3' },
    { type: 'TEXT_STARTS_WITH', value: 'Не переносим', color: '#e7e6e6' },
    { type: 'TEXT_EQ', value: STATUSES.undecided, color: '#f4cccc' },
];
const TRANSFER_COLORS: readonly { value: TransferChoice; color: string }[] = [
    { value: 'Да', color: '#d9ead3' },
    { value: 'Нет', color: '#e7e6e6' },
    { value: 'Не решено', color: '#f4cccc' },
];

/** Ширины колонок A–O (px); `_авто` скрыты. */
const WIDTHS = [190, 220, 95, 70, 120, 430, 85, 95, 105, 200, 95, 105, 280, 120, 120];

export interface RegistrySheetState {
    readonly sheetId: number;
    readonly conditionalFormatCount: number;
    readonly hasBasicFilter: boolean;
    /** Разделитель аргументов формул по локали таблицы. */
    readonly argSeparator?: ArgSeparator;
}

/** Запросы batchUpdate: лист очищается и пишется заново целиком (лист принадлежит реестру). */
export function registryRequests(state: RegistrySheetState, rows: readonly RegistryRow[], books: readonly string[], updatedAt: string): unknown[] {
    const { sheetId } = state;
    const width = REGISTRY_COLUMNS.length;
    const dataEnd = rows.length + 1;
    const summary = summaryBlock(books, updatedAt, state.argSeparator);
    const gridRows = Math.max(dataEnd, summary.length) + 20;
    const gridColumns = SUMMARY_COLUMN + SUMMARY_WIDTH + 1;
    const range = (r0: number, r1: number, c0: number, c1: number): object => ({ sheetId, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 });
    const statusRange = range(1, dataEnd, COL['Статус переноса'], COL['Статус переноса'] + 1);
    const transferRange = range(1, dataEnd, COL['Переносить?'], COL['Переносить?'] + 1);
    return [
        ...(state.hasBasicFilter ? [{ clearBasicFilter: { sheetId } }] : []),
        ...Array.from({ length: state.conditionalFormatCount }, () => ({ deleteConditionalFormatRule: { sheetId, index: 0 } })),
        { updateCells: { range: { sheetId }, fields: 'userEnteredValue,userEnteredFormat,textFormatRuns,dataValidation' } },
        {
            updateSheetProperties: {
                properties: { sheetId, gridProperties: { rowCount: gridRows, columnCount: gridColumns, frozenRowCount: 1 } },
                fields: 'gridProperties(rowCount,columnCount,frozenRowCount)',
            },
        },
        {
            updateCells: {
                range: range(0, dataEnd, 0, width),
                rows: [{ values: REGISTRY_COLUMNS.map((h) => str(h)) }, ...rows.map((r) => ({ values: rowCells(r) }))],
                fields: 'userEnteredValue,textFormatRuns',
            },
        },
        {
            updateCells: {
                range: range(0, summary.length, SUMMARY_COLUMN, SUMMARY_COLUMN + SUMMARY_WIDTH),
                rows: summary.map((cells) => ({ values: Array.from({ length: SUMMARY_WIDTH }, (_, i) => cells[i] ?? {}) })),
                fields: 'userEnteredValue,userEnteredFormat',
            },
        },
        {
            repeatCell: {
                range: range(0, 1, 0, width),
                cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: rgb('#efefef'), wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE' } },
                fields: 'userEnteredFormat(textFormat,backgroundColor,wrapStrategy,verticalAlignment)',
            },
        },
        {
            repeatCell: {
                range: range(1, dataEnd, 0, width),
                cell: { userEnteredFormat: { verticalAlignment: 'TOP', wrapStrategy: 'CLIP' } },
                fields: 'userEnteredFormat(verticalAlignment,wrapStrategy)',
            },
        },
        ...[COL['Краткое описание содержимого'], COL['Комментарий'], COL['Статус переноса']].map((c) => ({
            repeatCell: { range: range(1, dataEnd, c, c + 1), cell: { userEnteredFormat: { wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat.wrapStrategy' },
        })),
        {
            setDataValidation: {
                range: transferRange,
                rule: { condition: { type: 'ONE_OF_LIST', values: TRANSFER_OPTIONS.map((v) => ({ userEnteredValue: v })) }, strict: true, showCustomUi: true },
            },
        },
        ...STATUS_COLORS.map((c, index) => ({
            addConditionalFormatRule: {
                index,
                rule: { ranges: [statusRange], booleanRule: { condition: { type: c.type, values: [{ userEnteredValue: c.value }] }, format: { backgroundColor: rgb(c.color) } } },
            },
        })),
        ...TRANSFER_COLORS.map((c, i) => ({
            addConditionalFormatRule: {
                index: STATUS_COLORS.length + i,
                rule: { ranges: [transferRange], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: c.value }] }, format: { backgroundColor: rgb(c.color) } } },
            },
        })),
        { setBasicFilter: { filter: { range: range(0, dataEnd, 0, COL['Комментарий'] + 1) } } },
        ...WIDTHS.map((pixelSize, c) => ({
            updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties: { pixelSize }, fields: 'pixelSize' },
        })),
        {
            updateDimensionProperties: {
                range: { sheetId, dimension: 'COLUMNS', startIndex: COL['_авто: Переносить?'], endIndex: width },
                properties: { hiddenByUser: true },
                fields: 'hiddenByUser',
            },
        },
        {
            updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: width, endIndex: width + 1 }, properties: { pixelSize: 30 }, fields: 'pixelSize' },
        },
        ...[260, 70, 90, 130, 60, 110, 90].map((pixelSize, i) => ({
            updateDimensionProperties: {
                range: { sheetId, dimension: 'COLUMNS', startIndex: SUMMARY_COLUMN + i, endIndex: SUMMARY_COLUMN + i + 1 },
                properties: { pixelSize },
                fields: 'pixelSize',
            },
        })),
    ];
}

// ---------- источники и команда ----------

/** Все листы книги (и скрытые) с значениями — метаданные и `values:batchGet` Sheets API. */
export async function fetchSourceBook(name: string, spreadsheetId: string, tokens: TokenProvider, fetchImpl: typeof fetch = fetch): Promise<SourceBook> {
    const get = async (path: string): Promise<any> => {
        const response = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}${path}`, { headers: { Authorization: `Bearer ${await tokens()}` } });
        if (!response.ok) throw new Error(`Книга «${name}»: Sheets API ${response.status}: ${await response.text()}`);
        return response.json();
    };
    const meta = await get(`?fields=${encodeURIComponent('sheets.properties(sheetId,title,hidden,index)')}`);
    const props: { sheetId?: number; title?: string; hidden?: boolean; index?: number }[] = (meta.sheets ?? []).map((s: any) => s.properties ?? {});
    const ranges = props.map((p) => `ranges=${encodeURIComponent(`'${(p.title ?? '').replace(/'/g, "''")}'`)}`).join('&');
    const values = props.length === 0 ? { valueRanges: [] } : await get(`/values:batchGet?${ranges}`);
    return {
        name,
        spreadsheetId,
        sheets: props.map((p, i) => ({
            title: p.title ?? '',
            gid: p.sheetId ?? 0,
            hidden: p.hidden === true,
            index: p.index ?? i,
            values: ((values.valueRanges?.[i]?.values ?? []) as unknown[][]).map((r) => r.map((c) => String(c ?? ''))),
        })),
    };
}

/** Доступ к листу реестра в сводной таблице. */
export interface RegistryGateway {
    /** Лист по имени; `undefined` — листа нет. */
    sheetState(title: string): Promise<RegistrySheetState | undefined>;
    addSheet(title: string): Promise<number>;
    /** Разделитель аргументов формул по локали таблицы. */
    argSeparator(): Promise<ArgSeparator>;
    readGrid(title: string): Promise<SheetGrid>;
    applyRequests(requests: readonly unknown[]): Promise<void>;
}

export interface RegistryDeps {
    readonly gateway: RegistryGateway;
    readonly loadBooks: () => Promise<SourceBook[]>;
    readonly batchesDir: string;
    readonly now?: () => Date;
}

export interface RegistryResult {
    readonly dryRun: boolean;
    readonly rows: RegistryRow[];
    readonly warnings: string[];
    /** Строк, где сохранено значение пользователя («Переносить?» или «Комментарий»). */
    readonly preserved: number;
    readonly created: boolean;
}

export async function registryCommand(deps: RegistryDeps, options: { dryRun: boolean }): Promise<RegistryResult> {
    const [books, batches] = await Promise.all([deps.loadBooks(), readBatchStates(deps.batchesDir)]);
    const built = buildRegistryRows(books, batches);
    const state = await deps.gateway.sheetState(REGISTRY_SHEET);
    const existing = state ? existingUserColumns(await deps.gateway.readGrid(REGISTRY_SHEET)) : new Map<string, UserColumns>();
    const rows = applyUserColumns(built.rows, existing);
    const preserved = rows.filter((r) => r.transfer !== r.autoTransfer || r.comment !== r.autoComment).length;
    if (options.dryRun) return { dryRun: true, rows, warnings: built.warnings, preserved, created: false };
    const sheet = state ?? { sheetId: await deps.gateway.addSheet(REGISTRY_SHEET), conditionalFormatCount: 0, hasBasicFilter: false };
    const current = { ...sheet, argSeparator: await deps.gateway.argSeparator() };
    const updatedAt = `${(deps.now?.() ?? new Date()).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    await deps.gateway.applyRequests(registryRequests(current, rows, books.map((b) => b.name), updatedAt));
    return { dryRun: false, rows, warnings: built.warnings, preserved, created: state === undefined };
}
