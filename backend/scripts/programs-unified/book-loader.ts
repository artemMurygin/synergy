import { readFile } from 'node:fs/promises';
import { Workbook, type CellValue } from 'exceljs';
import type { InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import type { TokenProvider } from './google-auth';
import { sameSheet } from './sheet-names';
import { googleSheetName } from './sources';
import type { BookData } from './types';
import { internalLinkUrl, readXlsxHyperlinks, readXlsxLinks, type CellHyperlink } from './xlsx-links';

/** Id книги из ссылки на Google-таблицу из `raw-data-liks-list.json`. */
export function spreadsheetIdOf(url: string): string | undefined {
    return /\/spreadsheets\/d\/([\w-]+)/.exec(url)?.at(1);
}

/** Лист по метаданным Sheets API: имя как в Google, id для ссылок `gid=`, скрытость (D11). */
export interface SheetMeta {
    readonly title: string;
    readonly sheetId: number;
    readonly hidden: boolean;
}

export interface LoadedBook {
    readonly book: BookData;
    /** Внутренние гиперссылки всех листов, имена листов как в Google. */
    readonly links: InternalLink[];
    readonly meta: readonly SheetMeta[];
    /** Все гиперссылки ячеек; у внутренних `url` собран как ссылка Google на лист и диапазон. */
    readonly hyperlinks: readonly CellHyperlink[];
    readonly spreadsheetId?: string;
}

function text(value: CellValue): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if ('richText' in value) return value.richText.map((p) => p.text).join('');
    if ('formula' in value || 'sharedFormula' in value) return value.result === undefined ? '' : text(value.result);
    if ('text' in value) return typeof value.text === 'string' ? value.text : text(value.text);
    return '';
}

/** Имя листа как в Google: по метаданным (с учётом «/» и обрезки до 31 символа), без них — по таблице известных имён. */
function googleNameOf(xlsxName: string, index: number, meta: readonly SheetMeta[]): SheetMeta | undefined {
    const byIndex = meta.at(index);
    if (byIndex && sameSheet(byIndex.title, xlsxName)) return byIndex;
    return meta.find((m) => sameSheet(m.title, xlsxName));
}

/**
 * Разбирает xlsx-выгрузку книги в `BookData` (D0: источник — Google-таблица, снимок не хранится). Имена и
 * скрытость листов берутся из метаданных Sheets API, если они переданы.
 */
export async function parseWorkbook(id: string, data: Buffer | ArrayBuffer, meta: readonly SheetMeta[] = []): Promise<BookData> {
    const workbook = new Workbook();
    await workbook.xlsx.load(data as ArrayBuffer);
    return {
        id,
        sheets: workbook.worksheets.map((ws, index) => {
            const rows: string[][] = [];
            ws.eachRow({ includeEmpty: true }, (row, number) => {
                const cells: string[] = [];
                row.eachCell({ includeEmpty: true }, (cell, col) => {
                    cells[col - 1] = text(cell.isMerged ? cell.master.value : cell.value);
                });
                rows[number - 1] = Array.from(cells, (c) => c ?? '');
            });
            const known = googleNameOf(ws.name, index, meta);
            return {
                name: known?.title ?? googleSheetName(ws.name),
                hidden: known ? known.hidden : ws.state !== 'visible',
                rows: Array.from(rows, (r) => r ?? []),
            };
        }),
    };
}

/** Метаданные листов книги через Sheets API. */
export async function fetchSheetMeta(spreadsheetId: string, token: string): Promise<SheetMeta[]> {
    const fields = encodeURIComponent('sheets.properties(sheetId,title,hidden)');
    const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=${fields}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Метаданные книги ${spreadsheetId}: HTTP ${response.status}`);
    const data = (await response.json()) as { sheets?: { properties?: { sheetId?: number; title?: string; hidden?: boolean } }[] };
    return (data.sheets ?? []).map((s) => ({
        title: s.properties?.title ?? '',
        sheetId: s.properties?.sheetId ?? 0,
        hidden: s.properties?.hidden === true,
    }));
}

/** Экспорт книги в xlsx (книги доступны по ссылке; токен сервисного аккаунта — если есть). */
export async function fetchXlsx(spreadsheetId: string, token?: string): Promise<Buffer> {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error(`Экспорт книги ${spreadsheetId}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

/** Собирает книгу из xlsx и метаданных: значения, имена и скрытость листов как в Google, гиперссылки. */
export async function assembleBook(id: string, xlsx: Buffer, meta: readonly SheetMeta[], spreadsheetId?: string): Promise<LoadedBook> {
    const book = await parseWorkbook(id, xlsx, meta);
    const gids = Object.fromEntries(meta.map((m) => [String(m.sheetId), m.title]));
    const names = new Map<string, string>();
    const toGoogle = (xlsxName: string): string => {
        if (!names.has(xlsxName)) names.set(xlsxName, meta.find((m) => sameSheet(m.title, xlsxName))?.title ?? googleSheetName(xlsxName));
        return names.get(xlsxName) ?? xlsxName;
    };
    const gidOf = (sheet: string): number | undefined => meta.find((m) => sameSheet(m.title, sheet))?.sheetId;
    const hyperlinks = (await readXlsxHyperlinks(xlsx, toGoogle)).map((h) => {
        if (h.url !== undefined || h.location === undefined || spreadsheetId === undefined) return h;
        const url = internalLinkUrl(spreadsheetId, h.location, gidOf);
        return url === undefined ? h : { ...h, url };
    });
    return { book, links: await readXlsxLinks(xlsx, gids, toGoogle), meta, hyperlinks, ...(spreadsheetId === undefined ? {} : { spreadsheetId }) };
}

/** Читает книгу по ссылке из `raw-data-liks-list.json` (D0) с токеном сервисного аккаунта. */
export async function loadBookByUrl(id: string, url: string, tokens: TokenProvider): Promise<LoadedBook> {
    const spreadsheetId = spreadsheetIdOf(url);
    if (!spreadsheetId) throw new Error(`Не ссылка на Google-таблицу: ${url}`);
    const token = await tokens();
    const [meta, xlsx] = await Promise.all([fetchSheetMeta(spreadsheetId, token), fetchXlsx(spreadsheetId, token)]);
    return assembleBook(id, xlsx, meta, spreadsheetId);
}

export async function loadBookFromFile(id: string, path: string, meta: readonly SheetMeta[] = []): Promise<LoadedBook> {
    return assembleBook(id, await readFile(path), meta);
}
