import type { TokenProvider } from './google-auth';
import type { Header, HeaderGateway } from './header';
import type { CellLink, SheetGrid, SheetsGateway } from './sheet-merge';

interface CellData {
    userEnteredValue?: { stringValue: string };
    textFormatRuns?: { startIndex: number; format: { link: { uri: string } } }[];
}

/** Ячейки строк для `updateCells`: пустое значение — пустая ячейка, у ячеек со ссылкой — `textFormatRuns` с `link`. */
function cellRows(rows: readonly (readonly string[])[], links: readonly CellLink[] = []): { values: CellData[] }[] {
    const width = Math.max(0, ...rows.map((r) => r.length));
    return rows.map((row, r) => ({
        values: Array.from({ length: width }, (_, c): CellData => {
            const link = links.find((l) => l.row === r && l.column === c);
            const text = link?.text ?? row[c] ?? '';
            const cell: CellData = text === '' ? {} : { userEnteredValue: { stringValue: text } };
            if (link) cell.textFormatRuns = [{ startIndex: 0, format: { link: { uri: link.url } } }];
            return cell;
        }),
    }));
}

/**
 * REST-реализация `SheetsGateway` (Sheets API v4). Токен — сервисного аккаунта (`GOOGLE_SERVICE_ACCOUNT_KEY_FILE`).
 * Запись значений и гиперссылок — одним `batchUpdate`, чтобы при ошибке не осталось строк без ссылок.
 */
export class GoogleSheetsGateway implements SheetsGateway, HeaderGateway {
    constructor(
        private readonly spreadsheetId: string,
        private readonly tokens: TokenProvider,
        private readonly fetchImpl: typeof fetch = fetch,
    ) {}

    private async call(path: string, init?: RequestInit): Promise<any> {
        const response = await this.fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}${path}`, {
            ...init,
            headers: { Authorization: `Bearer ${await this.tokens()}`, 'Content-Type': 'application/json' },
        });
        if (!response.ok) throw new Error(`Sheets API ${response.status}: ${await response.text()}`);
        return response.json();
    }

    private batchUpdate(requests: readonly unknown[]): Promise<unknown> {
        return this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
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
        if (rows.length === 0) return;
        const sheetId = await this.sheetIdOf(sheet);
        const data = cellRows(rows, links);
        // явный диапазон ниже последней строки: существующие ячейки не затрагиваются
        await this.batchUpdate([
            {
                updateCells: {
                    range: {
                        sheetId,
                        startRowIndex: startRow - 1,
                        endRowIndex: startRow - 1 + rows.length,
                        startColumnIndex: 0,
                        endColumnIndex: data[0].values.length,
                    },
                    rows: data,
                    fields: 'userEnteredValue,textFormatRuns',
                },
            },
        ]);
    }

    private async sheetIdOf(sheet: string): Promise<number> {
        const meta = await this.call(`?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`);
        const id = (meta.sheets ?? []).find((s: any) => s.properties?.title === sheet)?.properties?.sheetId;
        if (id === undefined) throw new Error(`Лист «${sheet}» не найден`);
        return id;
    }

    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        const sheetId = await this.sheetIdOf(sheet);
        await this.batchUpdate([
            { insertDimension: { range: { sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + count }, inheritFromBefore: index > 0 } },
        ]);
    }

    /** Шапка одним batchUpdate: снять объединения строк 1–3 в ширине шапки, записать строки 1–4, объединить заново. */
    async writeHeader(sheet: string, header: Header): Promise<void> {
        const sheetId = await this.sheetIdOf(sheet);
        const data = cellRows(header.rows);
        const width = data[0]?.values.length ?? 0;
        await this.batchUpdate([
            { unmergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: header.rows.length - 1, startColumnIndex: 0, endColumnIndex: width } } },
            {
                updateCells: {
                    range: { sheetId, startRowIndex: 0, endRowIndex: header.rows.length, startColumnIndex: 0, endColumnIndex: width },
                    rows: data,
                    fields: 'userEnteredValue',
                },
            },
            ...header.merges.map((m) => ({
                mergeCells: {
                    range: { sheetId, startRowIndex: m.row, endRowIndex: m.row + 1, startColumnIndex: m.startColumn, endColumnIndex: m.endColumn + 1 },
                    mergeType: 'MERGE_ALL',
                },
            })),
        ]);
    }
}
