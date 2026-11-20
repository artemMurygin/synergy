import { columnIndex, type BookData, type SheetData } from './types';
import { sameSheet } from './sheet-names';
import { EXCLUDED_SHEET_NAMES, firstDataRowOf, type SheetSource } from './sources';

export interface ManifestProgram {
    /** `книга!лист!R<строка>`: ключ строки манифеста и ссылка происхождения. */
    readonly id: string;
    readonly book: string;
    readonly sheet: string;
    readonly row: number;
    readonly block: string;
    readonly faculty: string;
    readonly title: string;
}

export type SkipKind = 'faculty-header' | 'block-header' | 'empty-row' | 'no-title' | 'outside-blocks';

export interface ManifestSkip {
    readonly id: string;
    readonly book: string;
    readonly sheet: string;
    readonly row: number;
    readonly kind: SkipKind;
    readonly reason: string;
}

export interface SkippedSheet {
    readonly book: string;
    readonly sheet: string;
    readonly reason: string;
}

export interface Manifest {
    readonly programs: ManifestProgram[];
    readonly skipped: ManifestSkip[];
    readonly skippedSheets: SkippedSheet[];
}

const DIRECTION_CODE = /^\d{2}\.\d{2}\.\d{2}$/;

function clean(text: string | undefined): string {
    return (text ?? '').replace(/[\s ]+/g, ' ').trim();
}

/** Лист книги по имени из конфига (xlsx-имя «БАКСПЦ» или Google-имя «БАК/СПЦ»). */
function sheetByName(book: BookData, name: string): SheetData | undefined {
    return book.sheets.find((sheet) => sameSheet(sheet.name, name));
}

/**
 * Шапка блока: не меньше двух ячеек, целиком равных заголовкам колонок («Направление программы», «Форма
 * обучения», «Срок», «Стоимость», «МБ»), и ни одного кода направления. Ячейки данных вида «МБ ВО» или
 * «Стоимость 290 000» шапкой не считаются.
 */
const BLOCK_HEADER_CELL = /^(направлени[ея]( программы| подготовки)?|форма обучения|срок( обучения)?|стоимость( обучения)?|мб)$/i;
const ANY_DIRECTION_CODE = /\d{2}\.\d{2}\.\d{2}/;
function isBlockHeader(cells: readonly string[]): boolean {
    if (cells.some((cell) => ANY_DIRECTION_CODE.test(cell))) return false;
    return cells.filter((cell) => BLOCK_HEADER_CELL.test(clean(cell))).length >= 2;
}

function lastNonEmptyRow(rows: readonly (readonly string[])[]): number {
    for (let r = rows.length; r >= 1; r -= 1) {
        if ((rows[r - 1] ?? []).some((cell) => clean(cell) !== '')) return r;
    }
    return 0;
}

/** Заголовок факультета/блока: одно уникальное значение левее колонок названия (или повторённое слиянием). */
function headerText(cells: readonly string[], nameColumns: readonly number[]): string | undefined {
    const filled = cells.map((cell, index) => ({ index, text: clean(cell) })).filter((c) => c.text);
    if (filled.length === 0) return undefined;
    const distinct = new Set(filled.map((c) => c.text));
    if (distinct.size !== 1) return undefined;
    const text = filled[0].text;
    if (DIRECTION_CODE.test(text) || !/\p{L}{3,}/u.test(text)) return undefined;
    const leftmostBeforeName = filled[0].index < Math.min(...nameColumns);
    return filled.length >= 2 || leftmostBeforeName ? text : undefined;
}

function blockOf(source: SheetSource, row: number): string | undefined {
    if (!source.blocks) return source.sheet;
    return source.blocks.find((block) => row >= block.rows[0] && row <= block.rows[1])?.name;
}

/**
 * Манифест строк-источников (D4): для каждой книги и листа-источника список программ
 * (лист, строка, блок, факультет, название) и строк-пропусков с причиной. Скрытые листы и
 * «МБ ПО » с пробелом пропускаются целиком (D11).
 */
export function buildManifest(
    books: readonly BookData[],
    sources: readonly SheetSource[],
    firstDataRow: (sheet: string) => number = firstDataRowOf,
): Manifest {
    const programs: ManifestProgram[] = [];
    const skipped: ManifestSkip[] = [];
    const skippedSheets: SkippedSheet[] = [];

    for (const book of books) {
        for (const sheet of book.sheets) {
            if (sheet.hidden) {
                skippedSheets.push({ book: book.id, sheet: sheet.name, reason: 'скрытый лист' });
            } else if (EXCLUDED_SHEET_NAMES.has(sheet.name)) {
                skippedSheets.push({ book: book.id, sheet: sheet.name, reason: 'лист не учитывается' });
            }
        }
        for (const source of sources) {
            const sheet = sheetByName(book, source.sheet);
            if (!sheet || sheet.hidden || EXCLUDED_SHEET_NAMES.has(sheet.name)) continue;
            const nameColumns = source.nameColumns.map(columnIndex);
            const last = lastNonEmptyRow(sheet.rows);
            let faculty = '';
            let currentBlock = '';
            for (let row = firstDataRow(source.sheet); row <= last; row += 1) {
                const cells = sheet.rows[row - 1] ?? [];
                const id = `${book.id}!${sheet.name}!R${row}`;
                const base = { id, book: book.id, sheet: sheet.name, row };
                const block = blockOf(source, row);
                if (block !== undefined && block !== currentBlock) {
                    if (currentBlock !== '') faculty = '';
                    currentBlock = block;
                }
                if (isBlockHeader(cells)) {
                    skipped.push({ ...base, kind: 'block-header', reason: 'шапка блока (заголовки колонок)' });
                    continue;
                }
                const header = headerText(cells, nameColumns);
                if (header !== undefined) {
                    faculty = header;
                    skipped.push({ ...base, kind: 'faculty-header', reason: `заголовок факультета/блока: ${header}` });
                    continue;
                }
                if (cells.every((cell) => clean(cell) === '')) {
                    skipped.push({ ...base, kind: 'empty-row', reason: 'пустая строка' });
                    continue;
                }
                if (block === undefined) {
                    skipped.push({ ...base, kind: 'outside-blocks', reason: 'строка вне блоков листа' });
                    continue;
                }
                const title = nameColumns
                    .map((c) => clean(cells[c]))
                    .filter(Boolean)
                    .join(' / ');
                if (title === '') {
                    skipped.push({ ...base, kind: 'no-title', reason: 'нет названия программы' });
                    continue;
                }
                programs.push({ ...base, block, faculty, title });
            }
        }
    }
    // лист-источник, которого нет ни в одной книге, не должен молча давать нулевое покрытие
    for (const source of sources) {
        if (!books.some((book) => sheetByName(book, source.sheet))) {
            skippedSheets.push({ book: '', sheet: source.sheet, reason: 'лист-источник не найден ни в одной книге' });
        }
    }
    return { programs, skipped, skippedSheets };
}
