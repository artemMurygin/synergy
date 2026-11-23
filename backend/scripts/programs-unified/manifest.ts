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

export type SkipKind = 'faculty-header' | 'note' | 'block-header' | 'empty-row' | 'no-title' | 'outside-blocks' | 'card' | 'merged-repeat';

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
const BLOCK_HEADER_CELL =
    /^(направлени[ея]( программы| подготовки)?|название программы|код направления|господдержка|специальность|профиль|наименование образовательной программы|вступительные испытания|форма обучения|формы обучения|срок( обучения)?|стоимость( обучения)?|мб)$/i;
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

/** Сколько раз заголовок, растянутый слиянием, должен повториться, чтобы строку с боковой пометкой считать заголовком. */
const MERGED_HEADER_MIN = 4;

/**
 * Заголовок факультета/блока: одно уникальное значение левее колонок названия (или повторённое слиянием). Строка,
 * где одно значение растянуто слиянием (не меньше 4 ячеек и вдвое больше остальных, либо все значения строки растянуты слиянием) и рядом одна-две пометки
 * («ОБЩЕЖИТИЕ …», «На всех филиалах …» у Филиалов, «- набор на 02.2027» у Дубая), — тоже заголовок.
 */
function headerText(cells: readonly string[], nameColumns: readonly number[]): string | undefined {
    const filled = cells.map((cell, index) => ({ index, text: clean(cell) })).filter((c) => c.text);
    if (filled.length === 0) return undefined;
    const counts = new Map<string, number>();
    for (const c of filled) counts.set(c.text, (counts.get(c.text) ?? 0) + 1);
    const [top, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const merged =
        counts.size <= 3 &&
        topCount >= MERGED_HEADER_MIN &&
        (topCount >= 2 * (filled.length - topCount) || [...counts.values()].every((n) => n >= 2)) &&
        filled.some((c) => c.text === top && c.index < Math.min(...nameColumns));
    if (counts.size !== 1 && !merged) return undefined;
    const text = merged ? top : filled[0].text;
    if (DIRECTION_CODE.test(text) || !/\p{L}{3,}/u.test(text)) return undefined;
    const leftmostBeforeName = filled[0].index < Math.min(...nameColumns);
    return merged || filled.length >= 2 || leftmostBeforeName ? text : undefined;
}

/**
 * Пометки и баннеры прайса, похожие на заголовок факультета (одно значение, растянутое по строке): регламент скидок,
 * «Все цены …», «Программа Старт Up (на выбор) 1. … 2. …», «ПО - Профессиональное обучение …», «Набор закрыт».
 * Факультетом они не становятся (иначе агенты протягивают баннер в «Факультет» и берут его источником «Вуза»).
 */
const NOTE_PATTERNS: readonly RegExp[] = [
    /^программа\s+старт\s*up/i,
    /^(регламент|реестр скидок|все цены|оплата производится|ставка при|презентации и уп|информация по продукту)/i,
    /^по\s*[-–—]\s*профессиональное обучение/i,
    /набор\S*\s(?:.*\s)?закрыт|закрыт\S*\s+набор/i,
    /(?:^|\s)1\.\s.+\s2\.\s/,
];

export const isSheetNote = (text: string): boolean => NOTE_PATTERNS.some((pattern) => pattern.test(text));

/**
 * Строка ниже на листе повторяет шапку листа (`source.headerRows`): не меньше двух непустых ячеек совпадают
 * с заголовком своей колонки, и таких не меньше половины непустых — это шапка следующего блока («Продукт старт обучения | Категория слушателей …»).
 */
function repeatsHeader(cells: readonly string[], headerRows: readonly (readonly string[])[]): boolean {
    let same = 0;
    let filled = 0;
    cells.forEach((cell, c) => {
        const text = clean(cell);
        if (text === '') return;
        filled += 1;
        if (headerRows.some((h) => clean(h[c]) === text)) same += 1;
    });
    // строка данных может совпасть с шапкой в паре колонок («Набор групп», «УП+Презентация»): нужна хотя бы половина ячеек
    return same >= 2 && same * 2 >= filled;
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
            const facultyColumn = source.facultyColumn === undefined ? undefined : columnIndex(source.facultyColumn);
            const last = lastNonEmptyRow(sheet.rows);
            const headerRows = (source.headerRows ?? []).map((r) => sheet.rows[r - 1] ?? []);
            let faculty = '';
            let currentBlock = '';
            let previousTitle = '';
            const titleOf = (cells: readonly string[]): string =>
                source.title ??
                nameColumns
                    .map((c) => clean(cells[c]))
                    .filter(Boolean)
                    .join(' / ');
            for (let row = source.firstDataRow ?? firstDataRow(source.sheet); row <= last; row += 1) {
                const cells = sheet.rows[row - 1] ?? [];
                const id = `${book.id}!${sheet.name}!R${row}`;
                const base = { id, book: book.id, sheet: sheet.name, row };
                const block = blockOf(source, row);
                if (block !== undefined && block !== currentBlock) {
                    if (currentBlock !== '') faculty = '';
                    currentBlock = block;
                }
                // явная строка карточки-продукта (заглушка, карточка) — программа, даже если похожа на заголовок
                if (source.programRows?.includes(row) && block !== undefined && cells.some((cell) => clean(cell) !== '')) {
                    programs.push({ ...base, block, faculty, title: titleOf(cells) || `${sheet.name.trim()} · строка ${row}` });
                    continue;
                }
                if (isBlockHeader(cells) || source.blockHeaderRows?.includes(row) || (headerRows.length > 0 && repeatsHeader(cells, headerRows))) {
                    skipped.push({ ...base, kind: 'block-header', reason: 'шапка блока (заголовки колонок)' });
                    continue;
                }
                const header = headerText(cells, nameColumns);
                if (header !== undefined && isSheetNote(header)) {
                    skipped.push({ ...base, kind: 'note', reason: `пометка листа, не факультет: ${header}` });
                    continue;
                }
                const distinct = [...new Set(cells.map(clean).filter(Boolean))];
                if (header === undefined && source.singleCellHeaders && distinct.length === 1 && block !== undefined && !source.programRows) {
                    faculty = distinct[0];
                    skipped.push({ ...base, kind: 'faculty-header', reason: `заголовок раздела (одна ячейка): ${distinct[0]}` });
                    continue;
                }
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
                if (source.programRows && !source.programRows.includes(row)) {
                    skipped.push({ ...base, kind: 'card', reason: 'строка карточки продукта (контекст), не программа' });
                    continue;
                }
                const title = titleOf(cells);
                if (title === '') {
                    skipped.push({ ...base, kind: 'no-title', reason: 'нет названия программы' });
                    continue;
                }
                if (source.mergedRepeat && title === previousTitle && distinct.every((text) => text === title)) {
                    skipped.push({ ...base, kind: 'merged-repeat', reason: `продолжение объединённой ячейки записи выше: ${title}` });
                    continue;
                }
                previousTitle = title;
                // факультет в своей колонке той же строки (МАП, колонка A) важнее заголовка выше
                const ownFaculty = facultyColumn === undefined ? '' : clean(cells[facultyColumn]);
                programs.push({ ...base, block, faculty: ownFaculty || faculty, title });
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
