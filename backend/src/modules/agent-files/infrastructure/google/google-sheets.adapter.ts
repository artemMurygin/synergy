import type { sheets_v4 } from 'googleapis/build/src/apis/sheets';
import { InvalidRemoteSpecError } from '../../domain/errors';
import type { RemoteFileId } from '../../domain/google/remote-file-id';
import type {
    CellValue,
    ConditionType,
    SpreadsheetOperation,
} from '../../domain/google/spreadsheet-operations';
import { GoogleSheetsPort, type SheetValues } from '../../domain/ports/google-sheets.port';
import { withGoogleRetry, type GoogleRetryOptions } from './google-retry';

export type SheetsClient = Pick<sheets_v4.Sheets, 'spreadsheets'>;

export interface GoogleSheetsAdapterOptions {
    sheets: SheetsClient;
    retry: GoogleRetryOptions;
    /** Лимит ячеек в одном ответе `readRange`. */
    maxCells?: number;
}

const DEFAULT_MAX_CELLS = 5000;
const FORMATTED = 'FORMATTED_VALUE';

const CONDITION_TYPES: Record<ConditionType, string> = {
    greaterThan: 'NUMBER_GREATER',
    lessThan: 'NUMBER_LESS',
    equals: 'NUMBER_EQ',
    notEquals: 'NUMBER_NOT_EQ',
    between: 'NUMBER_BETWEEN',
    textContains: 'TEXT_CONTAINS',
    isEmpty: 'BLANK',
    isNotEmpty: 'NOT_BLANK',
};

type Request = sheets_v4.Schema$Request;

interface GridRange {
    sheetId: number;
    startRowIndex: number;
    endRowIndex: number;
    startColumnIndex: number;
    endColumnIndex: number;
}

function fail(message: string): never {
    throw new InvalidRemoteSpecError(message);
}

export function quoteSheet(name: string): string {
    return `'${name.replaceAll("'", "''")}'`;
}

function columnIndex(letters: string): number {
    let result = 0;
    for (const char of letters) result = result * 26 + (char.charCodeAt(0) - 64);
    return result;
}

function parseCell(cell: string): { column: number; row: number } {
    const match = /^([A-Z]+)(\d+)$/.exec(cell);
    if (!match) return fail(`Некорректная ячейка «${cell}»`);
    return { column: columnIndex(match[1]) - 1, row: Number(match[2]) - 1 };
}

function gridRange(sheetId: number, range: string): GridRange {
    const [from, to = from] = range.split(':');
    const start = parseCell(from);
    const end = parseCell(to);
    return {
        sheetId,
        startRowIndex: start.row,
        endRowIndex: end.row + 1,
        startColumnIndex: start.column,
        endColumnIndex: end.column + 1,
    };
}

function rgb(hex: string): { red: number; green: number; blue: number } {
    const value = (offset: number): number =>
        Math.round((parseInt(hex.slice(offset, offset + 2), 16) / 255) * 1000) / 1000;
    return { red: value(1), green: value(3), blue: value(5) };
}

function cellText(cell: CellValue): string | number | boolean | null {
    if (cell === null) return null;
    if ('text' in cell) return cell.text;
    if ('number' in cell) return cell.number;
    if ('boolean' in cell) return cell.boolean;
    return null;
}

/** Адаптер Google Sheets: операции в один `batchUpdate` и `values.batchUpdate`. */
export class GoogleSheetsAdapter extends GoogleSheetsPort {
    constructor(private readonly options: GoogleSheetsAdapterOptions) {
        super();
    }

    private call<T>(action: () => Promise<T>): Promise<T> {
        return withGoogleRetry(action, this.options.retry);
    }

    private async sheetList(id: RemoteFileId): Promise<{ sheetId: number; title: string }[]> {
        const response = await this.call(() =>
            this.options.sheets.spreadsheets.get({
                spreadsheetId: id,
                fields: 'sheets.properties(sheetId,title)',
            }),
        );
        return (response.data.sheets ?? []).map((sheet) => ({
            sheetId: sheet.properties?.sheetId ?? 0,
            title: sheet.properties?.title ?? '',
        }));
    }

    async apply(input: { id: RemoteFileId; operations: SpreadsheetOperation[] }): Promise<void> {
        if (input.operations.length === 0) return;
        const sheets = new Map<string, number>(
            (await this.sheetList(input.id)).map((sheet) => [sheet.title, sheet.sheetId]),
        );
        let nextSheetId = Math.max(0, ...sheets.values()) + 1000 + Math.floor(Math.random() * 1000);
        const sheetId = (name: string): number => {
            const found = sheets.get(name);
            if (found === undefined) return fail(`Лист «${name}» не найден в таблице`);
            return found;
        };

        const requests: Request[] = [];
        const rawData: sheets_v4.Schema$ValueRange[] = [];
        const formulaData: sheets_v4.Schema$ValueRange[] = [];

        for (const op of input.operations) {
            switch (op.type) {
                case 'writeRange': {
                    sheetId(op.sheet);
                    const range = `${quoteSheet(op.sheet)}!${op.range}`;
                    const hasFormula = op.values.some((row) =>
                        row.some((cell) => cell !== null && 'formula' in cell),
                    );
                    rawData.push({
                        range,
                        values: op.values.map((row) => row.map(cellText)),
                    });
                    if (hasFormula)
                        formulaData.push({
                            range,
                            values: op.values.map((row) =>
                                row.map((cell) =>
                                    cell !== null && 'formula' in cell ? cell.formula : null,
                                ),
                            ),
                        });
                    break;
                }
                case 'formatRange': {
                    const format: sheets_v4.Schema$CellFormat = {};
                    const fields: string[] = [];
                    const text: sheets_v4.Schema$TextFormat = {};
                    if (op.bold !== undefined) {
                        text.bold = op.bold;
                        fields.push('userEnteredFormat.textFormat.bold');
                    }
                    if (op.italic !== undefined) {
                        text.italic = op.italic;
                        fields.push('userEnteredFormat.textFormat.italic');
                    }
                    if (op.textColor !== undefined) {
                        text.foregroundColor = rgb(op.textColor);
                        fields.push('userEnteredFormat.textFormat.foregroundColor');
                    }
                    if (Object.keys(text).length > 0) format.textFormat = text;
                    if (op.wrap !== undefined) {
                        format.wrapStrategy = op.wrap ? 'WRAP' : 'OVERFLOW_CELL';
                        fields.push('userEnteredFormat.wrapStrategy');
                    }
                    if (op.backgroundColor !== undefined) {
                        format.backgroundColor = rgb(op.backgroundColor);
                        fields.push('userEnteredFormat.backgroundColor');
                    }
                    if (op.numberFormat !== undefined) {
                        format.numberFormat = { type: 'NUMBER', pattern: op.numberFormat };
                        fields.push('userEnteredFormat.numberFormat');
                    }
                    if (op.horizontalAlignment !== undefined) {
                        format.horizontalAlignment = op.horizontalAlignment;
                        fields.push('userEnteredFormat.horizontalAlignment');
                    }
                    requests.push({
                        repeatCell: {
                            range: gridRange(sheetId(op.sheet), op.range),
                            cell: { userEnteredFormat: format },
                            fields: fields.join(','),
                        },
                    });
                    break;
                }
                case 'conditionalFormat': {
                    const format: sheets_v4.Schema$CellFormat = {};
                    if (op.backgroundColor !== undefined)
                        format.backgroundColor = rgb(op.backgroundColor);
                    if (op.textColor !== undefined)
                        format.textFormat = { foregroundColor: rgb(op.textColor) };
                    requests.push({
                        addConditionalFormatRule: {
                            index: 0,
                            rule: {
                                ranges: [gridRange(sheetId(op.sheet), op.range)],
                                booleanRule: {
                                    condition: {
                                        type: CONDITION_TYPES[op.condition.type],
                                        values: op.condition.values.map((value) => ({
                                            userEnteredValue: value,
                                        })),
                                    },
                                    format,
                                },
                            },
                        },
                    });
                    break;
                }
                case 'addSheet': {
                    if (sheets.has(op.name)) return fail(`Лист «${op.name}» уже существует`);
                    const newId = nextSheetId++;
                    sheets.set(op.name, newId);
                    requests.push({
                        addSheet: { properties: { sheetId: newId, title: op.name } },
                    });
                    break;
                }
                case 'removeSheet': {
                    const target = sheetId(op.name);
                    sheets.delete(op.name);
                    requests.push({ deleteSheet: { sheetId: target } });
                    break;
                }
                case 'renameSheet': {
                    const target = sheetId(op.name);
                    if (sheets.has(op.newName)) return fail(`Лист «${op.newName}» уже существует`);
                    sheets.delete(op.name);
                    sheets.set(op.newName, target);
                    requests.push({
                        updateSheetProperties: {
                            properties: { sheetId: target, title: op.newName },
                            fields: 'title',
                        },
                    });
                    break;
                }
                case 'freeze': {
                    const grid: sheets_v4.Schema$GridProperties = {};
                    const fields: string[] = [];
                    if (op.rows !== undefined) {
                        grid.frozenRowCount = op.rows;
                        fields.push('gridProperties.frozenRowCount');
                    }
                    if (op.columns !== undefined) {
                        grid.frozenColumnCount = op.columns;
                        fields.push('gridProperties.frozenColumnCount');
                    }
                    requests.push({
                        updateSheetProperties: {
                            properties: { sheetId: sheetId(op.sheet), gridProperties: grid },
                            fields: fields.join(','),
                        },
                    });
                    break;
                }
                case 'columnWidth':
                    requests.push({
                        updateDimensionProperties: {
                            range: {
                                sheetId: sheetId(op.sheet),
                                dimension: 'COLUMNS',
                                startIndex: columnIndex(op.startColumn) - 1,
                                endIndex: columnIndex(op.endColumn),
                            },
                            properties: { pixelSize: op.pixels },
                            fields: 'pixelSize',
                        },
                    });
                    break;
                case 'addChart': {
                    const id = sheetId(op.sheet);
                    const source = (range: string): sheets_v4.Schema$ChartData => ({
                        sourceRange: { sources: [gridRange(id, range)] },
                    });
                    const spec: sheets_v4.Schema$ChartSpec = {};
                    if (op.title !== undefined) spec.title = op.title;
                    if (op.chartType === 'PIE') {
                        spec.pieChart = {
                            legendPosition: 'RIGHT_LEGEND',
                            series: source(op.dataRanges[0]),
                            ...(op.categoryRange === undefined
                                ? {}
                                : { domain: source(op.categoryRange) }),
                        };
                    } else {
                        spec.basicChart = {
                            chartType: op.chartType,
                            legendPosition: 'BOTTOM_LEGEND',
                            series: op.dataRanges.map((range) => ({
                                series: source(range),
                                targetAxis: 'LEFT_AXIS',
                            })),
                            ...(op.categoryRange === undefined
                                ? {}
                                : { domains: [{ domain: source(op.categoryRange) }] }),
                        };
                    }
                    requests.push({
                        addChart: {
                            chart: {
                                spec,
                                position: {
                                    overlayPosition: {
                                        anchorCell: { sheetId: id, rowIndex: 0, columnIndex: 8 },
                                    },
                                },
                            },
                        },
                    });
                    break;
                }
            }
        }

        if (requests.length > 0)
            await this.call(() =>
                this.options.sheets.spreadsheets.batchUpdate({
                    spreadsheetId: input.id,
                    requestBody: { requests },
                }),
            );
        if (rawData.length > 0)
            await this.call(() =>
                this.options.sheets.spreadsheets.values.batchUpdate({
                    spreadsheetId: input.id,
                    requestBody: { valueInputOption: 'RAW', data: rawData },
                }),
            );
        if (formulaData.length > 0)
            await this.call(() =>
                this.options.sheets.spreadsheets.values.batchUpdate({
                    spreadsheetId: input.id,
                    requestBody: { valueInputOption: 'USER_ENTERED', data: formulaData },
                }),
            );
    }

    async readRange(input: {
        id: RemoteFileId;
        range: string;
    }): Promise<{ rows: string[][]; nextRange?: string }> {
        const response = await this.call(() =>
            this.options.sheets.spreadsheets.values.get({
                spreadsheetId: input.id,
                range: input.range,
                valueRenderOption: FORMATTED,
            }),
        );
        const rows = stringRows(response.data.values);
        const maxCells = this.options.maxCells ?? DEFAULT_MAX_CELLS;
        const width = Math.max(1, ...rows.map((row) => row.length));
        const keep = Math.max(1, Math.floor(maxCells / width));
        if (rows.length <= keep) return { rows };

        const parsed = /^(.*!)?([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(
            response.data.range ?? input.range,
        );
        if (!parsed) return { rows: rows.slice(0, keep) };
        const [, prefix = '', fromCol, fromRow, toCol, toRow] = parsed;
        const nextRow = Number(fromRow) + keep;
        return {
            rows: rows.slice(0, keep),
            nextRange: `${prefix}${fromCol}${String(nextRow)}:${toCol}${toRow}`,
        };
    }

    async readAllValues(id: RemoteFileId): Promise<SheetValues[]> {
        const list = await this.sheetList(id);
        if (list.length === 0) return [];
        const response = await this.call(() =>
            this.options.sheets.spreadsheets.values.batchGet({
                spreadsheetId: id,
                ranges: list.map((sheet) => quoteSheet(sheet.title)),
                valueRenderOption: FORMATTED,
            }),
        );
        const ranges = response.data.valueRanges ?? [];
        return list.map((sheet, index) => ({
            sheet: sheet.title,
            sheetId: sheet.sheetId,
            rows: stringRows(ranges[index]?.values),
        }));
    }
}

function stringRows(values: unknown[][] | null | undefined): string[][] {
    return (values ?? []).map((row) =>
        row.map((cell) =>
            typeof cell === 'string'
                ? cell
                : cell === null || cell === undefined
                  ? ''
                  : JSON.stringify(cell),
        ),
    );
}
