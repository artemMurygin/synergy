import type { CellLink, SheetGrid, SheetsGateway } from './sheet-merge';
import type { Header, HeaderGateway } from './header';
import { columnLetter } from './types';

/** REST-реализация `SheetsGateway` (Sheets API v4); токен с правом записи — из `GOOGLE_ACCESS_TOKEN`. Живой записью не покрыта тестами. */
export class GoogleSheetsGateway implements SheetsGateway, HeaderGateway {
    constructor(
        private readonly spreadsheetId: string,
        private readonly accessToken = process.env.GOOGLE_ACCESS_TOKEN,
    ) {}

    private async call(path: string, init?: RequestInit): Promise<any> {
        if (!this.accessToken) throw new Error('GOOGLE_ACCESS_TOKEN не задан');
        const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}${path}`, {
            ...init,
            headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
        });
        if (!response.ok) throw new Error(`Sheets API ${response.status}: ${await response.text()}`);
        return response.json();
    }

    async readGrid(sheet: string): Promise<SheetGrid> {
        const fields = 'sheets.data.rowData.values(formattedValue,hyperlink)';
        const data = await this.call(`?ranges=${encodeURIComponent(`'${sheet}'`)}&fields=${encodeURIComponent(fields)}`);
        const rowData: any[] = data.sheets?.[0]?.data?.[0]?.rowData ?? [];
        return {
            rows: rowData.map((r) =>
                (r.values ?? []).map((v: any) => ({ value: v.formattedValue ?? '', hyperlink: v.hyperlink })),
            ),
        };
    }

    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly CellLink[] = []): Promise<void> {
        const width = Math.max(...rows.map((r) => r.length));
        const range = `'${sheet}'!A${startRow}:${columnLetter(width - 1)}${startRow + rows.length - 1}`;
        // PUT в явный диапазон ниже последней строки: существующие ячейки не затрагиваются
        await this.call(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
            method: 'PUT',
            body: JSON.stringify({ range, majorDimension: 'ROWS', values: rows }),
        });
        if (links.length > 0) await this.writeLinks(sheet, startRow, links);
    }

    /** Гиперссылки ячеек через batchUpdate (values API в режиме RAW ссылки не пишет). */
    private async writeLinks(sheet: string, startRow: number, links: readonly CellLink[]): Promise<void> {
        const sheetId = await this.sheetIdOf(sheet);
        const requests = links.map((link) => ({
            updateCells: {
                range: {
                    sheetId,
                    startRowIndex: startRow - 1 + link.row,
                    endRowIndex: startRow + link.row,
                    startColumnIndex: link.column,
                    endColumnIndex: link.column + 1,
                },
                rows: [
                    {
                        values: [
                            {
                                userEnteredValue: { stringValue: link.text },
                                textFormatRuns: [{ startIndex: 0, format: { link: { uri: link.url } } }],
                            },
                        ],
                    },
                ],
                fields: 'userEnteredValue,textFormatRuns',
            },
        }));
        await this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
    }

    private async sheetIdOf(sheet: string): Promise<number> {
        const meta = await this.call(`?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`);
        const id = (meta.sheets ?? []).find((s: any) => s.properties?.title === sheet)?.properties?.sheetId;
        if (id === undefined) throw new Error(`Лист «${sheet}» не найден`);
        return id;
    }

    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        const sheetId = await this.sheetIdOf(sheet);
        const requests = [
            { insertDimension: { range: { sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + count }, inheritFromBefore: index > 0 } },
        ];
        await this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
    }

    async writeHeader(sheet: string, header: Header): Promise<void> {
        const sheetId = await this.sheetIdOf(sheet);
        const width = Math.max(...header.rows.map((r) => r.length));
        const range = `'${sheet}'!A1:${columnLetter(width - 1)}${header.rows.length}`;
        await this.call(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
            method: 'PUT',
            body: JSON.stringify({ range, majorDimension: 'ROWS', values: header.rows }),
        });
        const requests = [
            { unmergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: header.rows.length - 1 } } },
            ...header.merges.map((m) => ({
                mergeCells: {
                    range: { sheetId, startRowIndex: m.row, endRowIndex: m.row + 1, startColumnIndex: m.startColumn, endColumnIndex: m.endColumn + 1 },
                    mergeType: 'MERGE_ALL',
                },
            })),
        ];
        await this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
    }
}
