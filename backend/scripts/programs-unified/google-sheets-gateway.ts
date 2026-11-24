import type { TokenProvider } from './google-auth';
import { argSeparatorOf, type ArgSeparator, type RegistryGateway, type RegistrySheetState } from './registry';
import { HEADER_OFFSET, splitMergesAtFrozen, type Header, type HeaderGateway } from './header';
import type { RgbColor, RowHighlightGateway } from './highlight';
import type { CellLink, CellWrite, GridCell, SheetGrid, SheetsGateway } from './sheet-merge';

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

const READ_GRID_FIELDS =
    'sheets.data.rowData.values(formattedValue,hyperlink,textFormatRuns(startIndex,format/link/uri),chipRuns(startIndex,chip/richLinkProperties/uri))';

interface RunLike {
    startIndex?: number;
    format?: { link?: { uri?: string } };
    chip?: { richLinkProperties?: { uri?: string } };
}

/**
 * Ссылки ячейки из run'ов: подпись — фрагмент значения от начала run'а до начала следующего run'а (любого вида).
 * Чип без гиперссылки ячейки даёт ссылку так же, как link-run.
 */
function linksOf(value: string, textRuns: RunLike[] | undefined, chipRuns: RunLike[] | undefined): { text: string; url: string }[] {
    const runs = [
        ...(textRuns ?? []).map((r) => ({ start: r.startIndex ?? 0, url: r.format?.link?.uri })),
        ...(chipRuns ?? []).map((r) => ({ start: r.startIndex ?? 0, url: r.chip?.richLinkProperties?.uri })),
    ].sort((a, b) => a.start - b.start);
    const links: { text: string; url: string }[] = [];
    runs.forEach((run, i) => {
        if (!run.url) return;
        const next = runs.slice(i + 1).find((r) => r.start > run.start);
        const text = value.slice(run.start, next?.start ?? value.length).trim();
        links.push({ text: text === '' ? run.url : text, url: run.url });
    });
    return links;
}

interface SheetProps {
    readonly sheetId: number;
    readonly rowCount: number;
    readonly columnCount: number;
    readonly frozenColumnCount: number;
}


/** Дописать строки/колонки сетки, если запись выходит за её границы (updateCells за границей сетки — ошибка API). */
function growRequests(props: SheetProps, rows: number, columns: number): unknown[] {
    const requests: unknown[] = [];
    if (rows > props.rowCount) requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: rows - props.rowCount } });
    if (columns > props.columnCount) {
        requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'COLUMNS', length: columns - props.columnCount } });
    }
    return requests;
}

/**
 * REST-реализация `SheetsGateway` (Sheets API v4). Токен — сервисного аккаунта (`GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`).
 * Запись значений и гиперссылок — одним `batchUpdate`, чтобы при ошибке не осталось строк без ссылок.
 */
export class GoogleSheetsGateway implements SheetsGateway, HeaderGateway, RegistryGateway, RowHighlightGateway {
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
        const fields = READ_GRID_FIELDS;
        const data = await this.call(`?ranges=${encodeURIComponent(`'${sheet}'`)}&fields=${encodeURIComponent(fields)}`);
        const rowData: any[] = data.sheets?.[0]?.data?.[0]?.rowData ?? [];
        return {
            rows: rowData.map((r) =>
                (r.values ?? []).map((v: any): GridCell => {
                    const value: string = v.formattedValue ?? '';
                    const links = linksOf(value, v.textFormatRuns, v.chipRuns);
                    return { value, hyperlink: v.hyperlink, ...(links.length > 0 ? { links } : {}) };
                }),
            ),
        };
    }

    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly CellLink[] = []): Promise<void> {
        if (rows.length === 0) return;
        const props = await this.propsOf(sheet);
        const sheetId = props.sheetId;
        const data = cellRows(rows, links);
        // явный диапазон ниже последней строки: существующие ячейки не затрагиваются
        await this.batchUpdate([
            ...growRequests(props, startRow - 1 + rows.length, data[0].values.length),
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

    private async propsOf(sheet: string): Promise<SheetProps> {
        const meta = await this.call(`?fields=${encodeURIComponent('sheets.properties(sheetId,title,gridProperties)')}`);
        const props = (meta.sheets ?? []).find((s: any) => s.properties?.title === sheet)?.properties;
        if (props?.sheetId === undefined) throw new Error(`Лист «${sheet}» не найден`);
        return {
            sheetId: props.sheetId,
            rowCount: props.gridProperties?.rowCount ?? Number.POSITIVE_INFINITY,
            columnCount: props.gridProperties?.columnCount ?? Number.POSITIVE_INFINITY,
            frozenColumnCount: props.gridProperties?.frozenColumnCount ?? 0,
        };
    }

    /**
     * Вставка колонок; в конце сетки (index >= числа колонок) — дописывание колонок, insertDimension там не работает.
     * Вставка внутри закреплённой зоны (index < frozenColumnCount) явно увеличивает число закреплённых колонок
     * в том же batchUpdate: закреплённая часть шапки остаётся той же, только шире.
     */
    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        const props = await this.propsOf(sheet);
        const sheetId = props.sheetId;
        if (index >= props.columnCount) {
            await this.batchUpdate([{ appendDimension: { sheetId, dimension: 'COLUMNS', length: index + count - props.columnCount } }]);
            return;
        }
        const frozen = index < props.frozenColumnCount
            ? [{ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenColumnCount: props.frozenColumnCount + count } }, fields: 'gridProperties.frozenColumnCount' } }]
            : [];
        await this.batchUpdate([
            { insertDimension: { range: { sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + count }, inheritFromBefore: index > 0 } },
            ...frozen,
        ]);
    }

    /** Записывает прямоугольник значений с ячейки (`startRow`, `startColumn`), 1-based строка и 0-based колонка; соседние ячейки не трогает. */
    async writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void> {
        if (rows.length === 0) return;
        const props = await this.propsOf(sheet);
        const width = Math.max(...rows.map((r) => r.length));
        const data = rows.map((row) => ({
            values: Array.from({ length: width }, (_, c): CellData => (row[c] ? { userEnteredValue: { stringValue: row[c] } } : {})),
        }));
        await this.batchUpdate([
            ...growRequests(props, startRow - 1 + rows.length, startColumn + width),
            {
                updateCells: {
                    range: {
                        sheetId: props.sheetId,
                        startRowIndex: startRow - 1,
                        endRowIndex: startRow - 1 + rows.length,
                        startColumnIndex: startColumn,
                        endColumnIndex: startColumn + width,
                    },
                    rows: data,
                    fields: 'userEnteredValue',
                },
            },
        ]);
    }

    /**
     * Точечная запись ячеек одним batchUpdate (по `updateCells` на ячейку): соседние ячейки не трогаются,
     * у ячеек со ссылкой — `textFormatRuns` с `link`.
     */
    async writeCells(sheet: string, cells: readonly CellWrite[]): Promise<void> {
        if (cells.length === 0) return;
        const props = await this.propsOf(sheet);
        const rows = Math.max(...cells.map((c) => c.row));
        const columns = Math.max(...cells.map((c) => c.column + 1));
        await this.batchUpdate([
            ...growRequests(props, rows, columns),
            ...cells.map((c) => {
                const cell: CellData = c.value === '' ? {} : { userEnteredValue: { stringValue: c.value } };
                if (c.hyperlink && c.value !== '') cell.textFormatRuns = [{ startIndex: 0, format: { link: { uri: c.hyperlink } } }];
                return {
                    updateCells: {
                        range: { sheetId: props.sheetId, startRowIndex: c.row - 1, endRowIndex: c.row, startColumnIndex: c.column, endColumnIndex: c.column + 1 },
                        rows: [{ values: [cell] }],
                        fields: 'userEnteredValue,textFormatRuns',
                    },
                };
            }),
        ]);
    }

    /**
     * Шапка одним batchUpdate: снять объединения строк шапки (кроме строки ID) в ширине шапки, записать четыре строки
     * шапки со строки `SHEET_ROWS.groupRow`, объединить заново. Строка-подпись над шапкой не трогается.
     * Объединения разбиваются по границе закреплённых колонок (Sheets API не объединяет через неё).
     */
    async writeHeader(sheet: string, header: Header): Promise<void> {
        const props = await this.propsOf(sheet);
        const sheetId = props.sheetId;
        const data = cellRows(header.rows);
        const width = data[0]?.values.length ?? 0;
        await this.batchUpdate([
            { unmergeCells: { range: { sheetId, startRowIndex: HEADER_OFFSET, endRowIndex: HEADER_OFFSET + header.rows.length - 1, startColumnIndex: 0, endColumnIndex: width } } },
            {
                updateCells: {
                    range: { sheetId, startRowIndex: HEADER_OFFSET, endRowIndex: HEADER_OFFSET + header.rows.length, startColumnIndex: 0, endColumnIndex: width },
                    rows: data,
                    fields: 'userEnteredValue',
                },
            },
            ...splitMergesAtFrozen(header.merges, props.frozenColumnCount).map((m) => ({
                mergeCells: {
                    range: { sheetId, startRowIndex: HEADER_OFFSET + m.row, endRowIndex: HEADER_OFFSET + m.row + 1, startColumnIndex: m.startColumn, endColumnIndex: m.endColumn + 1 },
                    mergeType: 'MERGE_ALL',
                },
            })),
        ]);
    }

    /** Лист по имени для реестра: id, число правил условного форматирования, есть ли автофильтр. */
    async sheetState(title: string): Promise<RegistrySheetState | undefined> {
        const fields = 'sheets(properties(sheetId,title),conditionalFormats(ranges(sheetId)),basicFilter(range(sheetId)))';
        const meta = await this.call(`?fields=${encodeURIComponent(fields)}`);
        const sheet = (meta.sheets ?? []).find((s: any) => s.properties?.title === title);
        if (sheet?.properties?.sheetId === undefined) return undefined;
        return {
            sheetId: sheet.properties.sheetId,
            conditionalFormatCount: (sheet.conditionalFormats ?? []).length,
            hasBasicFilter: sheet.basicFilter !== undefined,
        };
    }

    async addSheet(title: string): Promise<number> {
        const reply = await this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }) });
        return reply.replies[0].addSheet.properties.sheetId;
    }

    async argSeparator(): Promise<ArgSeparator> {
        const meta = await this.call(`?fields=${encodeURIComponent('properties.locale')}`);
        return argSeparatorOf(meta.properties?.locale);
    }

    async applyRequests(requests: readonly unknown[]): Promise<void> {
        await this.batchUpdate(requests);
    }

    /** Фон строк целиком одним batchUpdate (`repeatCell` без границ колонок); значения и прочий формат не трогаются. */
    async highlightRows(sheet: string, rows: readonly number[], color: RgbColor): Promise<void> {
        if (rows.length === 0) return;
        const { sheetId } = await this.propsOf(sheet);
        await this.batchUpdate(
            rows.map((row) => ({
                repeatCell: {
                    range: { sheetId, startRowIndex: row - 1, endRowIndex: row },
                    cell: { userEnteredFormat: { backgroundColor: color } },
                    fields: 'userEnteredFormat.backgroundColor',
                },
            })),
        );
    }
}
