import type { SheetGrid, SheetsGateway } from './sheet-merge';
import { columnLetter } from './types';

/** REST-реализация `SheetsGateway` (Sheets API v4); токен с правом записи — из `GOOGLE_ACCESS_TOKEN`. Живой записью не покрыта тестами. */
export class GoogleSheetsGateway implements SheetsGateway {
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

    async appendRows(sheet: string, startRow: number, rows: string[][]): Promise<void> {
        const width = Math.max(...rows.map((r) => r.length));
        const range = `'${sheet}'!A${startRow}:${columnLetter(width - 1)}${startRow + rows.length - 1}`;
        // PUT в явный диапазон ниже последней строки: существующие ячейки не затрагиваются
        await this.call(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
            method: 'PUT',
            body: JSON.stringify({ range, majorDimension: 'ROWS', values: rows }),
        });
    }
}
