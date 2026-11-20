import { readFile } from 'node:fs/promises';
import { Workbook, type CellValue } from 'exceljs';
import { googleSheetName } from './sources';
import type { BookData } from './types';

/** Id книги из ссылки на Google-таблицу из `raw-data-liks-list.json`. */
export function spreadsheetIdOf(url: string): string | undefined {
    return /\/spreadsheets\/d\/([\w-]+)/.exec(url)?.at(1);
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

/** Разбирает xlsx-выгрузку книги в `BookData` (D0: источник — Google-таблица, снимок не хранится). */
export async function parseWorkbook(id: string, data: Buffer | ArrayBuffer): Promise<BookData> {
    const workbook = new Workbook();
    await workbook.xlsx.load(data as ArrayBuffer);
    return {
        id,
        sheets: workbook.worksheets.map((ws) => {
            const rows: string[][] = [];
            ws.eachRow({ includeEmpty: true }, (row, number) => {
                const cells: string[] = [];
                row.eachCell({ includeEmpty: true }, (cell, col) => {
                    cells[col - 1] = text(cell.isMerged ? cell.master.value : cell.value);
                });
                rows[number - 1] = Array.from(cells, (c) => c ?? '');
            });
            return { name: googleSheetName(ws.name), hidden: ws.state !== 'visible', rows: Array.from(rows, (r) => r ?? []) };
        }),
    };
}

/** Читает книгу по ссылке: экспорт xlsx; токен доступа («читатель», задача 3.1) берётся из env. */
export async function loadBookByUrl(id: string, url: string, accessToken = process.env.GOOGLE_ACCESS_TOKEN): Promise<BookData> {
    const sheetId = spreadsheetIdOf(url);
    if (!sheetId) throw new Error(`Не ссылка на Google-таблицу: ${url}`);
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    if (!response.ok) throw new Error(`Книга ${id}: HTTP ${response.status}`);
    return parseWorkbook(id, await response.arrayBuffer());
}

export async function loadBookFromFile(id: string, path: string): Promise<BookData> {
    return parseWorkbook(id, await readFile(path));
}
