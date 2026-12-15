import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CellValue } from '../domain/cell-value';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import {
    SpreadsheetPort,
    type ReadRangeResult,
    type WorkbookInfo,
} from '../domain/ports/spreadsheet.port';
import type { SheetSpec } from '../domain/sheet-spec';
import type { CellValue as RecalculatedCell } from '../domain/verification/deterministic-checks';
import { assertZipWithinLimits } from './zip-guard';

/** Предел числа ячеек в одном ответе чтения по умолчанию. */
export const DEFAULT_MAX_READ_CELLS = 2000;

/** Больше стольких столбцов лист печатается альбомно. */
const WIDE_SHEET_COLUMNS = 6;

const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_MAGIC = Buffer.from('PK');
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const RANGE_PATTERN = /^([A-Za-z]{1,3})(\d{1,7})(?::([A-Za-z]{1,3})(\d{1,7}))?$/;

interface Range {
    firstRow: number;
    firstCol: number;
    lastRow: number;
    lastCol: number;
}

/** Реализация SpreadsheetPort на exceljs: читаем значения, не оформление. */
@Injectable()
export class ExcelJsSpreadsheet extends SpreadsheetPort {
    async cellValues(workbook: Buffer): Promise<RecalculatedCell[]> {
        const wb = await load(workbook);
        const cells: RecalculatedCell[] = [];
        wb.eachSheet((ws) => {
            ws.eachRow((row) => {
                row.eachCell((cell) => {
                    cells.push({
                        sheet: ws.name,
                        address: cell.address,
                        value: cellText(cell.value),
                    });
                });
            });
        });
        return cells;
    }

    async inspect(workbook: Buffer): Promise<WorkbookInfo> {
        const wb = await load(workbook);
        return {
            sheets: wb.worksheets.map((ws) => ({
                name: ws.name,
                rows: ws.rowCount,
                columns: ws.columnCount,
                hidden: ws.state !== 'visible',
            })),
        };
    }

    async read(
        workbook: Buffer,
        sheet: string,
        range?: string,
        maxCells = DEFAULT_MAX_READ_CELLS,
    ): Promise<ReadRangeResult> {
        const ws = requireSheet(await load(workbook), sheet);
        const target =
            range === undefined
                ? {
                      firstRow: 1,
                      firstCol: 1,
                      lastRow: Math.max(ws.rowCount, 1),
                      lastCol: Math.max(ws.columnCount, 1),
                  }
                : parseRange(range);
        if (range === undefined && ws.rowCount === 0) return { rows: [] };

        const width = target.lastCol - target.firstCol + 1;
        const rowLimit = Math.max(1, Math.floor(maxCells / width));
        const lastRow = Math.min(target.lastRow, target.firstRow + rowLimit - 1);

        const rows: CellValue[][] = [];
        for (let r = target.firstRow; r <= lastRow; r += 1) {
            const row: CellValue[] = [];
            for (let c = target.firstCol; c <= target.lastCol; c += 1) {
                row.push(readCell(ws.getCell(r, c)));
            }
            rows.push(row);
        }
        if (lastRow >= target.lastRow) return { rows };
        const nextRange = `${columnName(target.firstCol)}${String(lastRow + 1)}:${columnName(target.lastCol)}${String(target.lastRow)}`;
        return { rows, nextRange };
    }

    async create(sheets: readonly SheetSpec[]): Promise<Buffer> {
        const wb = new ExcelJS.Workbook();
        for (const spec of sheets) fillSheet(wb, spec);
        return save(wb);
    }

    async write(
        workbook: Buffer,
        sheet: string,
        range: string,
        values: readonly (readonly CellValue[])[],
    ): Promise<Buffer> {
        const wb = await load(workbook);
        const ws = requireSheet(wb, sheet);
        const target = parseRange(range);
        const isSingleCell = !range.includes(':');
        const height = values.length;
        const width = values.reduce((max, row) => Math.max(max, row.length), 0);
        if (
            !isSingleCell &&
            (height > target.lastRow - target.firstRow + 1 ||
                width > target.lastCol - target.firstCol + 1)
        ) {
            throw invalid(
                `Значения (${String(height)}×${String(width)}) не помещаются в диапазон ${range}`,
            );
        }
        values.forEach((row, r) => {
            row.forEach((value, c) => {
                setCell(ws.getCell(target.firstRow + r, target.firstCol + c), value);
            });
        });
        return save(wb);
    }

    async addSheet(workbook: Buffer, sheet: SheetSpec): Promise<Buffer> {
        const wb = await load(workbook);
        if (wb.getWorksheet(sheet.name) !== undefined) {
            throw invalid(`Лист «${sheet.name}» уже есть в книге`);
        }
        fillSheet(wb, sheet);
        return save(wb);
    }

    async removeSheet(workbook: Buffer, sheet: string): Promise<Buffer> {
        const wb = await load(workbook);
        const ws = requireSheet(wb, sheet);
        if (wb.worksheets.length === 1) throw invalid('Нельзя удалить единственный лист книги');
        wb.removeWorksheet(ws.id);
        return save(wb);
    }
}

async function load(data: Buffer): Promise<ExcelJS.Workbook> {
    if (data.subarray(0, OLE_MAGIC.length).equals(OLE_MAGIC)) {
        throw new WorkspaceError(WorkspaceErrorCode.PasswordProtected, 'Файл защищён паролем');
    }
    if (!data.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) throw corrupted();
    assertZipWithinLimits(data);
    const wb = new ExcelJS.Workbook();
    try {
        await wb.xlsx.load(toArrayBuffer(data));
    } catch (error) {
        throw corrupted(error);
    }
    return wb;
}

async function save(wb: ExcelJS.Workbook): Promise<Buffer> {
    return Buffer.from(await wb.xlsx.writeBuffer());
}

function corrupted(cause?: unknown): WorkspaceError {
    return new WorkspaceError(
        WorkspaceErrorCode.Corrupted,
        'Файл повреждён',
        cause instanceof Error ? cause : undefined,
    );
}

function invalid(message: string): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.InvalidSpec, message);
}

function requireSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
    const ws = wb.getWorksheet(name);
    if (ws === undefined) {
        throw new WorkspaceError(WorkspaceErrorCode.NotFound, `Лист «${name}» не найден`);
    }
    return ws;
}

function fillSheet(wb: ExcelJS.Workbook, spec: SheetSpec): void {
    const ws = wb.addWorksheet(spec.name);
    spec.header.forEach((title, c) => {
        ws.getCell(1, c + 1).value = title;
    });
    spec.rows.forEach((row, r) => {
        row.forEach((value, c) => {
            setCell(ws.getCell(r + 2, c + 1), value);
        });
    });
    spec.columnWidths?.forEach((width, c) => {
        ws.getColumn(c + 1).width = width;
    });
    if (spec.freezeHeader) ws.views = [{ state: 'frozen', ySplit: 1 }];
    // Печать: по ширине на одну страницу, высота не ограничена; широкая таблица — альбомная
    ws.pageSetup = {
        ...ws.pageSetup,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        orientation: spec.header.length > WIDE_SHEET_COLUMNS ? 'landscape' : 'portrait',
    };
}

function setCell(cell: ExcelJS.Cell, value: CellValue): void {
    if (value.kind === 'empty') {
        cell.value = null;
    } else if (value.kind === 'formula') {
        cell.value = { formula: value.formula };
    } else if (value.kind === 'date') {
        cell.value = new Date(value.value);
        cell.numFmt = DATE_ONLY_PATTERN.test(value.value) ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss';
    } else {
        // Текст остаётся строкой: exceljs не превращает `=...` в формулу.
        cell.value = value.value;
    }
}

function readCell(cell: ExcelJS.Cell): CellValue {
    if (cell.isMerged && cell.master !== cell) return { kind: 'empty' };
    return toCellValue(cell.value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function stringField(obj: Record<string, unknown>, key: string): string | undefined {
    const value = obj[key];
    return typeof value === 'string' ? value : undefined;
}

function richTextOf(value: unknown): string | undefined {
    if (!Array.isArray(value)) return undefined;
    const parts: unknown[] = value;
    return parts.map((part) => (isRecord(part) ? (stringField(part, 'text') ?? '') : '')).join('');
}

function toCellValue(raw: unknown): CellValue {
    if (raw === null || raw === undefined) return { kind: 'empty' };
    if (typeof raw === 'number') return { kind: 'number', value: raw };
    if (typeof raw === 'boolean') return { kind: 'boolean', value: raw };
    if (typeof raw === 'string') return { kind: 'text', value: raw };
    if (raw instanceof Date) {
        return Number.isNaN(raw.getTime())
            ? { kind: 'empty' }
            : { kind: 'date', value: dateValue(raw) };
    }
    if (!isRecord(raw)) return { kind: 'empty' };

    const formula = stringField(raw, 'formula') ?? stringField(raw, 'sharedFormula');
    if (formula !== undefined || 'sharedFormula' in raw) {
        const result = raw.result;
        if (result !== undefined && result !== null) return toCellValue(result);
        return { kind: 'formula', formula: formula ?? '' };
    }
    const richText = richTextOf(raw.richText);
    if (richText !== undefined) return { kind: 'text', value: richText };
    const text = stringField(raw, 'text');
    if (text !== undefined) return { kind: 'text', value: text };
    const error = stringField(raw, 'error');
    if (error !== undefined) return { kind: 'text', value: error };
    return { kind: 'empty' };
}

/** Полночь UTC читается как дата без времени, иначе ISO с временем. */
function dateValue(date: Date): string {
    const iso = date.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

function parseRange(range: string): Range {
    const match = RANGE_PATTERN.exec(range.trim());
    if (match === null)
        throw invalid(`Некорректный диапазон «${range}», ожидается вид A1 или A1:F50`);
    const [firstLetters, firstRowText, lastLetters, lastRowText] = [1, 2, 3, 4].map((index) =>
        groupOf(match, index),
    );
    const firstCol = columnNumber(firstLetters ?? '');
    const firstRow = Number(firstRowText);
    const lastCol = lastLetters === undefined ? firstCol : columnNumber(lastLetters);
    const lastRow = lastRowText === undefined ? firstRow : Number(lastRowText);
    if (firstRow < 1 || lastRow < firstRow || lastCol < firstCol) {
        throw invalid(`Некорректный диапазон «${range}»`);
    }
    return { firstRow, firstCol, lastRow, lastCol };
}

function groupOf(match: RegExpExecArray, index: number): string | undefined {
    return match[index];
}

function columnNumber(letters: string): number {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n;
}

function columnName(n: number): string {
    let name = '';
    for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
        name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
    }
    return name;
}

/** exceljs объявляет свой тип Buffer, несовместимый с Node Buffer: передаём чистый ArrayBuffer. */
function toArrayBuffer(data: Buffer): ArrayBuffer {
    return Uint8Array.from(data).buffer;
}

function cellText(value: ExcelJS.CellValue): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
        if ('error' in value) return value.error;
        if ('result' in value) return value.result === undefined ? '' : cellText(value.result);
        if ('richText' in value) return value.richText.map((r) => r.text).join('');
        if ('text' in value) return value.text;
        if (value instanceof Date) return value.toISOString();
        return '';
    }
    return String(value);
}
