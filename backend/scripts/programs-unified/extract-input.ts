import { SHEET_LAYOUTS } from '../../src/modules/sheets-qa/sheets-qa.config';
import type { LoadedBook } from './book-loader';
import type { Manifest, ManifestProgram } from './manifest';
import { crossedLinks, crossedNote, linkPriceAll, type MbLinkOptions, type MbLinkResult } from './price-mb-link';
import { sameSheet } from './sheet-names';
import { firstDataRowOf, type SheetSource } from './sources';
import { cellRef, columnLetter, type SheetData } from './types';
import { hasSecret, isBlacklisted } from './value-validator';

/** Ячейка-источник для агента: адрес `книга!лист!ячейка`, заголовок колонки, сырой текст, гиперссылки. */
export interface InputCell {
    readonly ref: string;
    readonly column: string;
    readonly header: string;
    readonly value: string;
    readonly hyperlinks?: readonly string[];
}

/** Строка связанного листа (МБ, «МБ квалификация», «МБ ПО») по итогу `link` (D5). */
export interface RelatedRow {
    readonly relation: string;
    /** Способ связи: `по ссылке`, `по названию (ссылка неверна)`, `по названиям`, `переопределение`, `нет МБ`, `лист не учитывается`. */
    readonly via: string;
    readonly note?: string;
    readonly linkNote?: string;
    /** Ссылка перекрещена с другой строкой прайса (manifestId): строка МБ подобрана по названию, проверить. */
    readonly crossedWith?: string;
    /** Куда вела гиперссылка прайса. */
    readonly link?: { readonly column: string; readonly targetSheet: string; readonly targetRow: number };
    readonly sheet?: string;
    readonly row?: number;
    readonly cells: readonly InputCell[];
}

/** Заголовок факультета/блока выше строки: источник для `протянуто`. */
export interface HeaderCell {
    readonly ref: string;
    readonly row: number;
    readonly text: string;
}

export interface ChunkProgram {
    readonly manifestId: string;
    readonly row: number;
    readonly title: string;
    readonly block: string;
    readonly faculty: string;
    readonly facultyHeader?: HeaderCell;
    readonly blockHeaderRow?: number;
    /** Первая непустая ячейка шапки блока (у листов с блоками: колледж / бакалавриат / ...): источник для «Уровня». */
    readonly blockHeader?: HeaderCell;
    /** Программа уже есть в сводной таблице (строки дизайна): слияние значения не перезапишет (D7). */
    readonly existingProgramId?: string;
    /** Пометки листа выше строки в её блоке («Набор закрыт», «ПО - …», регламент): контекст, не факультет. */
    readonly notes?: readonly HeaderCell[];
    readonly cells: readonly InputCell[];
    readonly related: readonly RelatedRow[];
    /** Ячейки, скрытые как секреты (D9): переносить нельзя. */
    readonly redacted: readonly string[];
}

export interface ChunkInput {
    readonly batch: string;
    readonly chunk: number;
    readonly chunks: number;
    readonly book: string;
    readonly sheet: string;
    /** Целевой лист сводной таблицы (D12), если не лист программ. */
    readonly target?: string;
    /** Подсказка по листу-источнику: держатель, смысл колонок (`SheetSource.hint`). */
    readonly sourceHint?: string;
    readonly programs: readonly ChunkProgram[];
}

export interface ExtractInputOptions {
    readonly loaded: LoadedBook;
    readonly source: SheetSource;
    readonly manifest: Manifest;
    readonly linkOptions: MbLinkOptions;
    readonly batch: string;
    readonly chunkSize: number;
    /** manifestId -> ПРГ-NNNN существующей программы. */
    readonly existing?: ReadonlyMap<string, string>;
    /** Ключ целевого листа (D12): попадает во вход агентов. */
    readonly target?: string;
}

const clean = (text: string): string => text.replace(/[\s ]+/g, ' ').trim();

function sheetOf(loaded: LoadedBook, name: string): SheetData | undefined {
    return loaded.book.sheets.find((s) => sameSheet(s.name, name));
}

/** Строки шапки листа: `SHEET_LAYOUTS` sheets-qa, иначе все строки выше первой строки данных. */
export function headerRowsOf(sheet: string): number[] {
    const key = Object.keys(SHEET_LAYOUTS).find((name) => sameSheet(name, sheet));
    const rows = key === undefined ? undefined : SHEET_LAYOUTS[key]?.headerRows;
    if (rows) return [...rows];
    return Array.from({ length: Math.max(0, firstDataRowOf(sheet) - 1) }, (_, i) => i + 1);
}

/** Строки шапки листа-источника: явные `headerRows`, строки выше `firstDataRow` источника, иначе по `SHEET_LAYOUTS`. */
export function sourceHeaderRows(source: SheetSource): number[] {
    if (source.headerRows) return [...source.headerRows];
    if (source.firstDataRow !== undefined) return Array.from({ length: Math.max(0, source.firstDataRow - 1) }, (_, i) => i + 1);
    return headerRowsOf(source.sheet);
}

/** Многоуровневый заголовок колонки: различающиеся непустые значения строк шапки сверху вниз через « / ». */
export function columnHeaders(sheet: SheetData, headerRows: readonly number[]): string[] {
    const width = Math.max(0, ...headerRows.map((r) => sheet.rows[r - 1]?.length ?? 0));
    return Array.from({ length: width }, (_, c) => {
        const parts: string[] = [];
        for (const r of headerRows) {
            const text = clean(sheet.rows[r - 1]?.[c] ?? '');
            if (text && !parts.includes(text)) parts.push(text);
        }
        return parts.join(' / ');
    });
}

function hyperlinkIndex(loaded: LoadedBook): Map<string, string[]> {
    const index = new Map<string, string[]>();
    for (const h of loaded.hyperlinks) {
        const url = h.url ?? h.location;
        if (url === undefined) continue;
        const key = cellRef(loaded.book.id, h.sheet, h.cell);
        index.set(key, [...(index.get(key) ?? []), url]);
    }
    return index;
}

function rowCells(
    bookId: string,
    sheet: SheetData,
    row: number,
    headers: readonly string[],
    links: ReadonlyMap<string, string[]>,
    redacted: string[],
    sideColumns: ReadonlySet<string> = new Set(),
): InputCell[] {
    const cells: InputCell[] = [];
    (sheet.rows[row - 1] ?? []).forEach((raw, c) => {
        if (clean(raw) === '') return;
        const column = columnLetter(c);
        if (sideColumns.has(column)) return;
        const ref = cellRef(bookId, sheet.name, `${column}${row}`);
        if (isBlacklisted(ref) || hasSecret(raw)) {
            if (!redacted.includes(ref)) redacted.push(ref);
            return;
        }
        const hyperlinks = links.get(ref);
        cells.push({ ref, column, header: headers[c] ?? '', value: raw, ...(hyperlinks ? { hyperlinks } : {}) });
    });
    return cells;
}

function headerCellOf(bookId: string, sheet: SheetData, row: number): HeaderCell | undefined {
    const cells = sheet.rows[row - 1] ?? [];
    const c = cells.findIndex((cell) => clean(cell) !== '');
    if (c === -1) return undefined;
    return { ref: cellRef(bookId, sheet.name, `${columnLetter(c)}${row}`), row, text: clean(cells[c]) };
}

function chunked<T>(items: readonly T[], size: number): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
}

/**
 * Входы агентов извлечения (D6): манифест листа разбит на чанки до `chunkSize` программ; у каждой программы —
 * сырые ячейки строки прайса с адресами и многоуровневыми заголовками колонок, связанные строки МБ по итогу
 * `link` (D5), заголовок факультета/блока выше и гиперссылки ячеек. Ячейки с секретами не передаются (D9).
 */
export function buildChunkInputs(options: ExtractInputOptions): ChunkInput[] {
    const { loaded, source, manifest } = options;
    const sheet = sheetOf(loaded, source.sheet);
    if (!sheet) throw new Error(`Лист «${source.sheet}» не найден в книге ${loaded.book.id}`);
    const bookId = loaded.book.id;
    const links = hyperlinkIndex(loaded);
    const topHeaders = columnHeaders(sheet, sourceHeaderRows(source));
    const skipped = manifest.skipped.filter((s) => sameSheet(s.sheet, sheet.name));
    const headersOf = new Map<string, string[]>();
    const relatedHeaders = (name: string, target: SheetData): string[] => {
        if (!headersOf.has(name)) headersOf.set(name, columnHeaders(target, headerRowsOf(name)));
        return headersOf.get(name) ?? [];
    };

    const sideColumns = new Set(source.sideColumns ?? []);
    const blockHeaderRows = new Set(skipped.filter((s) => s.kind === 'block-header').map((s) => s.row));
    // шапка блока из нескольких строк подряд (форма над базой и сроком у МАП, МТИ, Дубая, Филиалов) склеивается
    const headerRunOf = (last: number): number[] => {
        const run = [last];
        while (blockHeaderRows.has(run[0] - 1)) run.unshift(run[0] - 1);
        return run;
    };
    const blockStartOf = (block: string): number => source.blocks?.find((b) => b.name === block)?.rows[0] ?? 1;

    const programs = manifest.programs.filter((p) => sameSheet(p.sheet, sheet.name));
    const linksOf = new Map(programs.map((p) => [p.row, linkPriceAll({ ...p, cells: sheet.rows[p.row - 1] ?? [] }, options.linkOptions)]));
    const idOfRow = new Map(programs.map((p) => [p.row, p.id]));
    const crossed = crossedLinks(programs.map((p) => ({ row: p.row, links: linksOf.get(p.row) ?? [] })));
    const toChunkProgram = (p: ManifestProgram): ChunkProgram => {
        const redacted: string[] = [];
        const above = skipped.filter((s) => s.row < p.row);
        const blockHeader = above.filter((s) => s.kind === 'block-header').at(-1);
        const faculty = above.filter((s) => s.kind === 'faculty-header').at(-1);
        // у листов с блоками своя шапка блока важнее общей шапки листа
        const blockHeaders = blockHeader ? columnHeaders(sheet, headerRunOf(blockHeader.row)) : [];
        const headers = topHeaders.map((h, c) => blockHeaders[c] || h);
        blockHeaders.forEach((h, c) => {
            headers[c] ||= h;
        });
        // колонки с контактами сотрудников (по заголовку) не передаются (D9)
        const programSide = new Set(sideColumns);
        if (source.excludeHeaders) headers.forEach((h, c) => source.excludeHeaders?.test(h) && programSide.add(columnLetter(c)));
        const linkResults: readonly MbLinkResult[] = linksOf.get(p.row) ?? [];
        const related: RelatedRow[] = linkResults.map((result) => {
            const target = result.targetSheet === undefined ? undefined : sheetOf(loaded, result.targetSheet);
            const usable = target && !target.hidden && result.targetRow !== undefined && result.via !== 'лист не учитывается';
            const cross = crossed.find((c) => c.row === p.row && c.relation === result.relation);
            const note = [result.note, cross ? crossedNote(cross.withRow) : undefined].filter(Boolean).join('; ');
            return {
                relation: result.relation,
                via: result.via,
                ...(note ? { note } : {}),
                ...(cross ? { crossedWith: idOfRow.get(cross.withRow) ?? String(cross.withRow) } : {}),
                ...(result.linkNote ? { linkNote: result.linkNote } : {}),
                ...(result.link ? { link: result.link } : {}),
                ...(result.targetSheet === undefined ? {} : { sheet: result.targetSheet }),
                ...(result.targetRow === undefined ? {} : { row: result.targetRow }),
                cells: usable ? rowCells(bookId, target, result.targetRow!, relatedHeaders(target.name, target), links, redacted) : [],
            };
        });
        // карточка продукта (ТФ): строки карточки — связанные строки того же листа
        if (source.cardRows) {
            const [from, to] = source.cardRows;
            for (let r = from; r <= Math.min(to, sheet.rows.length); r += 1) {
                if (r === p.row) continue;
                const cells = rowCells(bookId, sheet, r, [], links, redacted);
                if (cells.length > 0) related.push({ relation: 'card', via: 'карточка продукта', sheet: sheet.name, row: r, cells });
            }
        }
        const facultyHeader = faculty ? headerCellOf(bookId, sheet, faculty.row) : undefined;
        const blockHeaderCell = blockHeader ? headerCellOf(bookId, sheet, blockHeader.row) : undefined;
        const blockStart = blockStartOf(p.block);
        const notes = above
            .filter((s) => s.kind === 'note' && s.row >= blockStart)
            .map((s) => headerCellOf(bookId, sheet, s.row))
            .filter((h): h is HeaderCell => h !== undefined);
        const existing = options.existing?.get(p.id);
        return {
            manifestId: p.id,
            row: p.row,
            title: p.title,
            block: p.block,
            faculty: p.faculty,
            ...(facultyHeader ? { facultyHeader } : {}),
            ...(blockHeader ? { blockHeaderRow: blockHeader.row } : {}),
            ...(blockHeaderCell ? { blockHeader: blockHeaderCell } : {}),
            ...(existing ? { existingProgramId: existing } : {}),
            ...(notes.length > 0 ? { notes } : {}),
            cells: rowCells(bookId, sheet, p.row, headers, links, redacted, programSide),
            related,
            redacted,
        };
    };

    const parts = chunked(programs, Math.max(1, options.chunkSize));
    return parts.map((part, i) => ({
        batch: options.batch,
        chunk: i + 1,
        chunks: parts.length,
        book: bookId,
        sheet: sheet.name,
        ...(options.target && options.target !== 'programs' ? { target: options.target } : {}),
        ...(source.hint ? { sourceHint: source.hint } : {}),
        programs: part.map(toChunkProgram),
    }));
}

/** Имя файла чанка: `chunk-01.input.json`. */
export function chunkFile(chunk: number, kind: string): string {
    return `chunk-${String(chunk).padStart(2, '0')}.${kind}.json`;
}
