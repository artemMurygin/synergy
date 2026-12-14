/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/explicit-function-return-type -- двойники Google API */
import { describe, expect, it } from 'vitest';
import { RemoteFileId } from '../../../domain/google/remote-file-id';
import { SpreadsheetOperation } from '../../../domain/google/spreadsheet-operations';
import {
    GoogleSheetsAdapter,
    type SheetsClient,
} from '../../../infrastructure/google/google-sheets.adapter';

const id = RemoteFileId.of('sh1');
const retry = { maxRetries: 0, sleep: () => Promise.resolve() };
const ops = (...inputs: unknown[]) => inputs.map((i) => SpreadsheetOperation.of(i));

function setup(options: { valueRanges?: any[]; getValues?: any } = {}) {
    const calls: { method: string; params: any }[] = [];
    const rec = (method: string, result: (p: any) => any) => (params: any) => {
        calls.push({ method, params });
        return Promise.resolve({ data: result(params) });
    };
    const client = {
        spreadsheets: {
            get: rec('get', () => ({
                sheets: [
                    { properties: { sheetId: 0, title: 'Main' } },
                    { properties: { sheetId: 7, title: "It's" } },
                ],
            })),
            batchUpdate: rec('batchUpdate', () => ({ replies: [] })),
            values: {
                batchUpdate: rec('values.batchUpdate', () => ({})),
                get: rec('values.get', () => options.getValues ?? { values: [] }),
                batchGet: rec('values.batchGet', () => ({
                    valueRanges: options.valueRanges ?? [],
                })),
            },
        },
    } as unknown as SheetsClient;
    return { adapter: new GoogleSheetsAdapter({ sheets: client, retry }), calls };
}

const named = (calls: { method: string; params: any }[], name: string) =>
    calls.filter((c) => c.method === name);

describe('GoogleSheetsAdapter.apply', () => {
    it('переводит структурные операции в один spreadsheets.batchUpdate', async () => {
        const { adapter, calls } = setup();
        await adapter.apply({
            id,
            operations: ops(
                {
                    type: 'formatRange',
                    sheet: 'Main',
                    range: 'A1:B2',
                    bold: true,
                    backgroundColor: '#ff0000',
                    horizontalAlignment: 'CENTER',
                    numberFormat: '0.00',
                },
                {
                    type: 'conditionalFormat',
                    sheet: 'Main',
                    range: 'C1:C9',
                    condition: { type: 'greaterThan', values: ['5'] },
                    backgroundColor: '#00ff00',
                },
                { type: 'addSheet', name: 'New' },
                { type: 'renameSheet', name: 'Main', newName: 'Home' },
                { type: 'freeze', sheet: 'Home', rows: 1, columns: 2 },
                {
                    type: 'columnWidth',
                    sheet: 'New',
                    startColumn: 'B',
                    endColumn: 'C',
                    pixels: 150,
                },
                { type: 'removeSheet', name: "It's" },
                {
                    type: 'addChart',
                    sheet: 'Home',
                    chartType: 'COLUMN',
                    dataRanges: ['B1:B5'],
                    categoryRange: 'A1:A5',
                    title: 'T',
                },
            ),
        });
        const batches = named(calls, 'batchUpdate');
        expect(batches).toHaveLength(1);
        const requests = batches[0].params.requestBody.requests as any[];
        expect(batches[0].params.spreadsheetId).toBe('sh1');
        const kinds = requests.map((r) => Object.keys(r)[0]);
        expect(kinds).toEqual([
            'repeatCell',
            'addConditionalFormatRule',
            'addSheet',
            'updateSheetProperties',
            'updateSheetProperties',
            'updateDimensionProperties',
            'deleteSheet',
            'addChart',
        ]);
        const repeat = requests[0].repeatCell;
        expect(repeat.range).toEqual({
            sheetId: 0,
            startRowIndex: 0,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: 2,
        });
        expect(repeat.cell.userEnteredFormat.textFormat.bold).toBe(true);
        expect(repeat.cell.userEnteredFormat.horizontalAlignment).toBe('CENTER');
        expect(repeat.cell.userEnteredFormat.numberFormat).toEqual({
            type: 'NUMBER',
            pattern: '0.00',
        });
        expect(repeat.cell.userEnteredFormat.backgroundColor.red).toBeCloseTo(1);
        expect(repeat.fields).toContain('userEnteredFormat.textFormat.bold');
        const rule = requests[1].addConditionalFormatRule.rule;
        expect(rule.booleanRule.condition).toEqual({
            type: 'NUMBER_GREATER',
            values: [{ userEnteredValue: '5' }],
        });
        expect(rule.ranges[0]).toMatchObject({
            sheetId: 0,
            startRowIndex: 0,
            endRowIndex: 9,
            startColumnIndex: 2,
            endColumnIndex: 3,
        });
        const newSheetId = requests[2].addSheet.properties.sheetId;
        expect(typeof newSheetId).toBe('number');
        expect(requests[3].updateSheetProperties).toMatchObject({
            properties: { sheetId: 0, title: 'Home' },
            fields: 'title',
        });
        expect(requests[4].updateSheetProperties).toMatchObject({
            properties: { sheetId: 0, gridProperties: { frozenRowCount: 1, frozenColumnCount: 2 } },
        });
        expect(requests[5].updateDimensionProperties).toMatchObject({
            range: { sheetId: newSheetId, dimension: 'COLUMNS', startIndex: 1, endIndex: 3 },
            properties: { pixelSize: 150 },
            fields: 'pixelSize',
        });
        expect(requests[6].deleteSheet).toEqual({ sheetId: 7 });
        const chart = requests[7].addChart.chart;
        expect(chart.spec.title).toBe('T');
        expect(chart.spec.basicChart.chartType).toBe('COLUMN');
        expect(chart.spec.basicChart.series).toHaveLength(1);
        expect(chart.spec.basicChart.domains).toHaveLength(1);
        expect(chart.position.overlayPosition.anchorCell.sheetId).toBe(0);
    });

    it('пишет значения RAW, формулы USER_ENTERED', async () => {
        const { adapter, calls } = setup();
        await adapter.apply({
            id,
            operations: ops({
                type: 'writeRange',
                sheet: "It's",
                range: 'A1:C1',
                values: [['=1+1', 5, { formula: '=SUM(B1:B2)' }]],
            }),
        });
        expect(named(calls, 'batchUpdate')).toHaveLength(0);
        const writes = named(calls, 'values.batchUpdate');
        const raw = writes.find((w) => w.params.requestBody.valueInputOption === 'RAW');
        const entered = writes.find(
            (w) => w.params.requestBody.valueInputOption === 'USER_ENTERED',
        );
        expect(raw?.params.requestBody.data).toEqual([
            { range: "'It''s'!A1:C1", values: [['=1+1', 5, null]] },
        ]);
        expect(entered?.params.requestBody.data).toEqual([
            { range: "'It''s'!A1:C1", values: [[null, null, '=SUM(B1:B2)']] },
        ]);
    });

    it('неизвестный лист — InvalidRemoteSpecError', async () => {
        const { adapter } = setup();
        await expect(
            adapter.apply({ id, operations: ops({ type: 'freeze', sheet: 'Nope', rows: 1 }) }),
        ).rejects.toThrow(/Nope/);
    });

    it('без операций ничего не вызывает', async () => {
        const { adapter, calls } = setup();
        await adapter.apply({ id, operations: [] });
        expect(calls).toHaveLength(0);
    });
});

describe('GoogleSheetsAdapter.readRange', () => {
    it('читает FORMATTED_VALUE', async () => {
        const { adapter, calls } = setup({
            getValues: { range: 'Main!A1:B2', values: [['a', 1], ['b']] },
        });
        const result = await adapter.readRange({ id, range: 'Main!A1:B2' });
        expect(result).toEqual({ rows: [['a', '1'], ['b']] });
        expect(calls[0].params).toMatchObject({
            spreadsheetId: 'sh1',
            range: 'Main!A1:B2',
            valueRenderOption: 'FORMATTED_VALUE',
        });
    });

    it('обрезает по лимиту и отдаёт nextRange', async () => {
        const rows = Array.from({ length: 2000 }, (_, i) => [`r${String(i)}`, 'x', 'y']);
        const { adapter } = setup({ getValues: { range: "'My Sheet'!A1:C2000", values: rows } });
        const result = await adapter.readRange({ id, range: "'My Sheet'!A1:C2000" });
        expect(result.rows.length).toBeLessThan(2000);
        expect(result.rows.length).toBeGreaterThan(0);
        expect(result.nextRange).toBe(`'My Sheet'!A${String(result.rows.length + 1)}:C2000`);
    });
});

describe('GoogleSheetsAdapter.readAllValues', () => {
    it('возвращает значения всех листов', async () => {
        const { adapter, calls } = setup({
            valueRanges: [{ values: [['x', 1]] }, {}],
        });
        const result = await adapter.readAllValues(id);
        expect(result).toEqual([
            { sheet: 'Main', sheetId: 0, rows: [['x', '1']] },
            { sheet: "It's", sheetId: 7, rows: [] },
        ]);
        const batchGet = named(calls, 'values.batchGet')[0];
        expect(batchGet.params.ranges).toEqual(["'Main'", "'It''s'"]);
        expect(batchGet.params.valueRenderOption).toBe('FORMATTED_VALUE');
    });
});
