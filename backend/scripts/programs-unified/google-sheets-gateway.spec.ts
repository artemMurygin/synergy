import { describe, expect, it } from 'vitest';
import { GoogleSheetsGateway } from './google-sheets-gateway';

interface Call {
    readonly url: string;
    readonly method: string;
    readonly body?: any;
}

function fakeFetch(calls: Call[], gridProperties?: { rowCount: number; columnCount: number }): typeof fetch {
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
    it('снимает объединения только в ширине шапки и пишет её одним batchUpdate', async () => {
        const calls: Call[] = [];
        const gateway = new GoogleSheetsGateway('book', tokens, fakeFetch(calls));
        await gateway.writeHeader('Программы', {
            rows: [['Группа', ''], ['', ''], ['A', 'B'], ['a', 'b']],
            merges: [{ row: 0, startColumn: 0, endColumn: 1 }],
        });
        const writes = calls.filter((c) => c.method !== 'GET');
        expect(writes).toHaveLength(1);
        const [unmerge, values, merge] = writes[0].body.requests;
        expect(unmerge.unmergeCells.range).toEqual({ sheetId: 42, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 });
        expect(values.updateCells.range).toMatchObject({ startRowIndex: 0, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 2 });
        expect(merge.mergeCells.range).toEqual({ sheetId: 42, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 2 });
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
