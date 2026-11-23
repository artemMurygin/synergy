import { createHash } from 'node:crypto';

export interface GridCell {
    readonly value: string;
    readonly hyperlink?: string;
    /** Ссылки из `textFormatRuns` и `chipRuns` (подпись и адрес); только у ячеек, где они есть. */
    readonly links?: readonly { readonly text: string; readonly url: string }[];
}

export interface SheetGrid {
    /** `rows[r - 1][c]`, строка 1 = индекс 0. */
    readonly rows: readonly (readonly GridCell[])[];
}

/** Доступ к Google Sheets; реализация — `GoogleSheetsGateway`, в тестах — заглушка. */
export interface SheetsGateway {
    readGrid(sheet: string): Promise<SheetGrid>;
    /**
     * Дописывает строки, начиная со строки `startRow` (1-based). Существующие ячейки не меняет.
     * `links` — гиперссылки ячеек дописываемых строк (`row` — индекс в `rows`, `column` — 0-based).
     */
    appendRows(sheet: string, startRow: number, rows: string[][], links?: readonly CellLink[]): Promise<void>;
}

export interface CellLink {
    readonly row: number;
    readonly column: number;
    readonly text: string;
    readonly url: string;
}

/** Ячейка для точечной записи: 1-based строка, 0-based колонка; `hyperlink` — ссылка на весь текст ячейки. */
export interface CellWrite {
    readonly row: number;
    readonly column: number;
    readonly value: string;
    readonly hyperlink?: string;
}

export type ExtractionMethod = 'скопировано' | 'разобрано' | 'протянуто' | 'по ссылке' | 'выведено';

export interface BatchValue {
    readonly fieldId: string;
    readonly value: string;
    readonly source: string;
    readonly method: ExtractionMethod | string;
    readonly note?: string;
    /** Гиперссылка в ячейке, если есть. */
    readonly hyperlink?: string;
}

export interface BatchProgram {
    readonly programId: string;
    readonly values: readonly BatchValue[];
}

export interface MergeOptions {
    readonly programsSheet: string;
    readonly originSheet: string;
    readonly batch: string;
    /** ID поля с ID программы (колонка «ПРГ-NNNN»). */
    readonly idFieldId: string;
    /** Номер строки (1-based) с ID полей: 4. */
    readonly headerIdRow: number;
}

export interface MergeResult {
    readonly appendedPrograms: number;
    readonly appendedOrigin: number;
    readonly skippedExisting: string[];
    readonly divergent: number;
}

/** ID служебных полей в строке ID шапки (заголовки для человека — «Пачка» и «Статус проверки»). */
export const BATCH_COLUMN = 'service.batch';
export const STATUS_COLUMN = 'service.review_status';
export const STATUS_DRAFT = 'черновик';
export const STATUS_REVIEWED = 'проверено экспертом';
export const DIVERGES_NOTE = 'расходится с таблицей';

export class RevisionConflictError extends Error {
    constructor(sheet: string) {
        super(`Лист «${sheet}» изменился между чтением и записью: слияние остановлено, повторите после перечитывания`);
    }
}

/** Отпечаток содержимого листа (значения и ссылки): Drive-ревизии у Sheets не покрывают правки ячеек. */
export function revisionOf(grid: SheetGrid): string {
    const hash = createHash('sha1');
    for (const row of grid.rows) hash.update(JSON.stringify(row.map((c) => [c.value, c.hyperlink ?? ''])));
    return hash.digest('hex');
}

/** Последняя непустая строка (1-based); 0 для пустого листа. */
export function lastFilledRow(grid: SheetGrid): number {
    for (let i = grid.rows.length - 1; i >= 0; i--) if (grid.rows[i].some((c) => c.value !== '')) return i + 1;
    return 0;
}

/**
 * Слияние пачки (D7, D8): дописывает новые программы в конец листа со служебными колонками и пишет «Происхождение».
 * Существующие строки не трогаются; значения существующих программ сверяются, расхождения идут в «Происхождение».
 */
export async function mergeBatch(
    gateway: SheetsGateway,
    programs: readonly BatchProgram[],
    options: MergeOptions,
): Promise<MergeResult> {
    const before = await gateway.readGrid(options.programsSheet);
    const idRow = before.rows[options.headerIdRow - 1] ?? [];
    const columns = new Map<string, number>();
    idRow.forEach((cell, i) => {
        if (cell.value !== '' && !columns.has(cell.value)) columns.set(cell.value, i);
    });
    const idColumn = columns.get(options.idFieldId);
    if (idColumn === undefined) throw new Error(`В строке ${options.headerIdRow} нет колонки ${options.idFieldId}`);
    const batchColumn = columns.get(BATCH_COLUMN);
    const statusColumn = columns.get(STATUS_COLUMN);
    if (batchColumn === undefined || statusColumn === undefined) {
        throw new Error(`В шапке нет служебных колонок ${BATCH_COLUMN} («Пачка») и ${STATUS_COLUMN} («Статус проверки»)`);
    }

    const existing = new Map<string, readonly GridCell[]>();
    for (let r = options.headerIdRow; r < before.rows.length; r++) {
        const id = before.rows[r][idColumn]?.value;
        if (id) existing.set(id, before.rows[r]);
    }

    const seen = new Set<string>();
    for (const program of programs) {
        if (seen.has(program.programId)) throw new Error(`Дубль ${program.programId} в пачке: слияние остановлено`);
        seen.add(program.programId);
    }

    const width = Math.max(idRow.length, ...[...columns.values()].map((c) => c + 1));
    const newRows: string[][] = [];
    const links: CellLink[] = [];
    const origin: string[][] = [];
    const skippedExisting: string[] = [];
    let divergent = 0;

    for (const program of programs) {
        for (const v of program.values) {
            if (!columns.has(v.fieldId)) throw new Error(`Поля ${v.fieldId} нет в шапке (программа ${program.programId}): сначала словарь (D2)`);
        }
        const current = existing.get(program.programId);
        if (current) {
            skippedExisting.push(program.programId);
            for (const v of program.values) {
                const cell = current[columns.get(v.fieldId)!]?.value ?? '';
                const diverges = cell !== v.value;
                if (diverges) divergent++;
                origin.push(originRow(program.programId, v, options.batch, diverges ? DIVERGES_NOTE : v.note ?? ''));
            }
            continue;
        }
        const row: string[] = Array.from({ length: width }, () => '');
        for (const v of program.values) {
            const column = columns.get(v.fieldId)!;
            row[column] = v.value;
            if (v.hyperlink) links.push({ row: newRows.length, column, text: v.value, url: v.hyperlink });
            origin.push(originRow(program.programId, v, options.batch, v.note ?? ''));
        }
        row[idColumn] = program.programId;
        row[batchColumn] = options.batch;
        row[statusColumn] = STATUS_DRAFT;
        newRows.push(row);
    }

    // проверка ревизии прямо перед записью
    const revision = revisionOf(before);
    const fresh = await gateway.readGrid(options.programsSheet);
    if (revisionOf(fresh) !== revision) throw new RevisionConflictError(options.programsSheet);

    if (newRows.length > 0) await gateway.appendRows(options.programsSheet, lastFilledRow(fresh) + 1, newRows, links);
    if (origin.length > 0) {
        const originGrid = await gateway.readGrid(options.originSheet);
        await gateway.appendRows(options.originSheet, lastFilledRow(originGrid) + 1, origin);
    }
    return { appendedPrograms: newRows.length, appendedOrigin: origin.length, skippedExisting, divergent };
}

/** Строка «Происхождения»: ID программы, ID поля, значение, источник, способ, примечание, пачка. */
export function originRow(programId: string, v: BatchValue, batch: string, note: string): string[] {
    return [programId, v.fieldId, v.value, v.source, v.method, note, batch];
}
