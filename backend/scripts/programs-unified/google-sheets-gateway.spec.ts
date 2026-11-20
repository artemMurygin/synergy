import { describe, expect, it } from 'vitest';
import { GoogleSheetsGateway } from './google-sheets-gateway';

interface Call {
    readonly url: string;
    readonly method: string;
    readonly body?: any;
}

function fakeFetch(calls: Call[]): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
        const payload = url.includes('fields=') && url.includes('sheetId')
            ? { sheets: [{ properties: { sheetId: 42, title: 'Программы' } }] }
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
