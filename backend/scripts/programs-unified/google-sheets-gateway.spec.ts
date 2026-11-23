import { describe, expect, it } from 'vitest';
import { GoogleSheetsGateway } from './google-sheets-gateway';

interface Call {
    readonly url: string;
    readonly method: string;
    readonly body?: any;
}

function fakeFetch(calls: Call[], gridProperties?: { rowCount: number; columnCount: number; frozenColumnCount?: number }): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
        const payload = url.includes('fields=') && url.includes('sheetId')
            ? { sheets: [{ properties: { sheetId: 42, title: 'Программы', gridProperties } }] }
            : {};
        return new Response(JSON.stringify(payload), { status: 200 });
    }) as typeof fetch;
}

const tokens = async (): Promise<string> => 'token';

describe('GoogleSheetsGateway.appendRows', () => {
    it('пишет значения и гиперссылки одним batchUpdate (updateCells): строк без ссылок не остаётся', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls));
        await gateway.appendRows('Программы', 10, [['ПРГ-0001', 'МБ'], ['ПРГ-0002', '']], [
            { row: 0, column: 1, text: 'МБ', url: 'https://docs.google.com/x#gid=1&range=17:17' },
        ]);

        const writes = calls.filter((c) => c.method !== 'GET');
        expect(writes).toHaveLength(1);
        expect(writes[0].url).toContain(':batchUpdate');
        const [request] = writes[0].body.requests;
        expect(request.updateCells.range).toEqual({ sheetId: 42, startRowIndex: 9, endRowIndex: 11, startColumnIndex: 0, endColumnIndex: 2 });
        expect(request.updateCells.fields).toBe('userEnteredValue,textFormatRuns');
        const [first, second] = request.updateCells.rows;
        expect(first.values[0]).toEqual({ userEnteredValue: { stringValue: 'ПРГ-0001' } });
        expect(first.values[1]).toEqual({
            userEnteredValue: { stringValue: 'МБ' },
            textFormatRuns: [{ startIndex: 0, format: { link: { uri: 'https://docs.google.com/x#gid=1&range=17:17' } } }],
        });
        expect(second.values[1]).toEqual({});
    });
});

describe('GoogleSheetsGateway.writeHeader', () => {
    it('снимает объединения только в ширине шапки и пишет её одним batchUpdate под строкой-подписью', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls));
        await gateway.writeHeader('Программы', {
            rows: [['Группа', ''], ['', ''], ['A', 'B'], ['a', 'b']],
            merges: [{ row: 0, startColumn: 0, endColumn: 1 }],
        });
        const writes = calls.filter((c) => c.method !== 'GET');
        expect(writes).toHaveLength(1);
        const [unmerge, values, merge] = writes[0].body.requests;
        expect(unmerge.unmergeCells.range).toEqual({ sheetId: 42, startRowIndex: 1, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 2 });
        expect(values.updateCells.range).toMatchObject({ startRowIndex: 1, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 2 });
        expect(merge.mergeCells.range).toEqual({ sheetId: 42, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 2 });
    });
});

describe('GoogleSheetsGateway: границы сетки', () => {
    it('appendRows дописывает строки сетки, если запись выходит за её границы', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 10, columnCount: 5 }));
        await gateway.appendRows('Программы', 10, [['a'], ['b'], ['c']]);
        const [grow, write] = calls.filter((c) => c.method !== 'GET')[0].body.requests;
        expect(grow).toEqual({ appendDimension: { sheetId: 42, dimension: 'ROWS', length: 2 } });
        expect(write.updateCells.range.endRowIndex).toBe(12);
    });

    it('insertColumns в конце сетки дописывает колонки (appendDimension)', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 10, columnCount: 5 }));
        await gateway.insertColumns('Программы', 5, 2);
        expect(calls.filter((c) => c.method !== 'GET')[0].body.requests).toEqual([
            { appendDimension: { sheetId: 42, dimension: 'COLUMNS', length: 2 } },
        ]);
    });

    it('writeRange пишет только свой прямоугольник', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 100, columnCount: 5 }));
        await gateway.writeRange('Программы', 5, 3, [['x', 'y'], ['z', '']]);
        const [write] = calls.filter((c) => c.method !== 'GET')[0].body.requests;
        expect(write.updateCells.range).toEqual({ sheetId: 42, startRowIndex: 4, endRowIndex: 6, startColumnIndex: 3, endColumnIndex: 5 });
        expect(write.updateCells.fields).toBe('userEnteredValue');
        expect(write.updateCells.rows[1].values).toEqual([{ userEnteredValue: { stringValue: 'z' } }, {}]);
    });
});

describe('GoogleSheetsGateway: закреплённые колонки', () => {
    it('writeHeader не объединяет через границу закреплённых колонок (фикстура: 8 закреплённых, группа A–I)', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 100, columnCount: 12, frozenColumnCount: 8 }));
        const group = ['Паспорт программы', ...Array.from({ length: 8 }, () => ''), 'Продолжение', '', ''];
        await gateway.writeHeader('Программы', {
            rows: [group, Array(12).fill(''), Array(12).fill('t'), Array.from({ length: 12 }, (_, i) => `f${i}`)],
            merges: [
                { row: 0, startColumn: 0, endColumn: 8 },
                { row: 0, startColumn: 9, endColumn: 11 },
            ],
        });
        const requests = calls.filter((c) => c.method !== 'GET')[0].body.requests;
        const merges = requests.filter((r: any) => r.mergeCells).map((r: any) => [r.mergeCells.range.startColumnIndex, r.mergeCells.range.endColumnIndex]);
        // A–H (закреплённые) отдельно, I — одна ячейка без объединения, J–L как было
        expect(merges).toEqual([
            [0, 8],
            [9, 12],
        ]);
        expect(merges.every(([start, end]: number[]) => end <= 8 || start >= 8)).toBe(true);
    });

    it('insertColumns внутри закреплённой зоны увеличивает frozenColumnCount в том же batchUpdate', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 100, columnCount: 20, frozenColumnCount: 8 }));
        await gateway.insertColumns('Программы', 3, 1);
        expect(calls.filter((c) => c.method !== 'GET')[0].body.requests).toEqual([
            { insertDimension: { range: { sheetId: 42, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 }, inheritFromBefore: true } },
            { updateSheetProperties: { properties: { sheetId: 42, gridProperties: { frozenColumnCount: 9 } }, fields: 'gridProperties.frozenColumnCount' } },
        ]);
    });

    it('insertColumns на границе и правее закреплённой зоны frozenColumnCount не меняет', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 100, columnCount: 20, frozenColumnCount: 8 }));
        await gateway.insertColumns('Программы', 8, 1);
        expect(calls.filter((c) => c.method !== 'GET')[0].body.requests).toEqual([
            { insertDimension: { range: { sheetId: 42, dimension: 'COLUMNS', startIndex: 8, endIndex: 9 }, inheritFromBefore: true } },
        ]);
    });
});

describe('GoogleSheetsGateway.writeCells', () => {
    it('пишет только указанные ячейки, со ссылками, одним batchUpdate', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls, { rowCount: 100, columnCount: 20 }));
        await gateway.writeCells('Программы', [
            { row: 7, column: 8, value: 'Факультет' },
            { row: 9, column: 2, value: 'МБ', hyperlink: 'https://x' },
        ]);
        const writes = calls.filter((c) => c.method !== 'GET');
        expect(writes).toHaveLength(1);
        const [first, second] = writes[0].body.requests;
        expect(first.updateCells.range).toEqual({ sheetId: 42, startRowIndex: 6, endRowIndex: 7, startColumnIndex: 8, endColumnIndex: 9 });
        expect(first.updateCells.rows).toEqual([{ values: [{ userEnteredValue: { stringValue: 'Факультет' } }] }]);
        expect(second.updateCells.rows[0].values[0].textFormatRuns).toEqual([{ startIndex: 0, format: { link: { uri: 'https://x' } } }]);
    });
});

describe('GoogleSheetsGateway.highlightRows', () => {
    it('заливает строки целиком одним batchUpdate и меняет только backgroundColor', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls));
        await gateway.highlightRows('Программы', [583, 585], { red: 1, green: 0.949, blue: 0.8 });
        const writes = calls.filter((c) => c.method !== 'GET');
        expect(writes).toHaveLength(1);
        expect(writes[0].body.requests).toEqual([583, 585].map((row) => ({
            repeatCell: {
                range: { sheetId: 42, startRowIndex: row - 1, endRowIndex: row },
                cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 0.949, blue: 0.8 } } },
                fields: 'userEnteredFormat.backgroundColor',
            },
        })));
    });
});

describe('GoogleSheetsGateway.readGrid: ссылки', () => {
    function readWith(values: unknown[], calls: Call[] = []): Promise<Awaited<ReturnType<GoogleSheetsGateway['readGrid']>>> {
        const fetchImpl = (async (input: string | URL | Request) => {
            calls.push({ url: String(input), method: 'GET' });
            return new Response(JSON.stringify({ sheets: [{ data: [{ rowData: [{ values }] }] }] }), { status: 200 });
        }) as typeof fetch;
        return new GoogleSheetsGateway('book', tokens, fetchImpl).readGrid('Лист');
    }

    it('запрашивает textFormatRuns и chipRuns', async () => {
        const calls: Call[] = [];
        await readWith([], calls);
        const fields = decodeURIComponent(calls[0].url);
        expect(fields).toContain('textFormatRuns(startIndex,format/link/uri)');
        expect(fields).toContain('chipRuns(startIndex,chip/richLinkProperties/uri)');
    });

    it('чип без hyperlink даёт ссылку; value и hyperlink не меняются', async () => {
        const grid = await readWith([
            { formattedValue: 'Презентация', chipRuns: [{ startIndex: 0, chip: { richLinkProperties: { uri: 'https://x/1' } } }] },
            { formattedValue: 'просто' },
        ]);
        expect(grid.rows[0][0]).toEqual({ value: 'Презентация', hyperlink: undefined, links: [{ text: 'Презентация', url: 'https://x/1' }] });
        expect(grid.rows[0][1].links).toBeUndefined();
        expect(grid.rows[0][1].value).toBe('просто');
    });

    it('два link-run дают две ссылки с подписями', async () => {
        const grid = await readWith([
            {
                formattedValue: 'Сайт\nПлан',
                hyperlink: 'https://a',
                textFormatRuns: [
                    { startIndex: 0, format: { link: { uri: 'https://a' } } },
                    { startIndex: 4, format: {} },
                    { startIndex: 5, format: { link: { uri: 'https://b' } } },
                ],
            },
        ]);
        expect(grid.rows[0][0].hyperlink).toBe('https://a');
        expect(grid.rows[0][0].links).toEqual([
            { text: 'Сайт', url: 'https://a' },
            { text: 'План', url: 'https://b' },
        ]);
    });
});
