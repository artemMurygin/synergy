import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { SheetSpec } from '../domain/sheet-spec';
import { ExcelJsSpreadsheet } from './exceljs-spreadsheet';

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

async function load(data: Buffer): Promise<ExcelJS.Workbook> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(data as unknown as ArrayBuffer);
    return wb;
}

const summary = (): SheetSpec =>
    SheetSpec.of({
        name: 'Сводка',
        header: ['Имя', 'Кол-во', 'Готово'],
        rows: [
            ['a', 1, true],
            ['b', 2.5, false],
            ['=1+1', null, { formula: 'B2+B3' }],
        ],
        columnWidths: [30, 12],
    });

describe('ExcelJsSpreadsheet write', () => {
    const sheets = new ExcelJsSpreadsheet();

    it('creates a workbook with types, widths and frozen header', async () => {
        const data = await sheets.create([summary()]);

        const wb = await load(data);
        const ws = wb.getWorksheet('Сводка');
        expect(ws?.getCell('A1').value).toBe('Имя');
        expect(ws?.getCell('B2').value).toBe(1);
        expect(ws?.getCell('B3').value).toBe(2.5);
        expect(ws?.getCell('C2').value).toBe(true);
        expect(ws?.getColumn(1).width).toBe(30);
        expect(ws?.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    });

    it('keeps =1+1 as text, formula only via explicit field', async () => {
        const data = await sheets.create([summary()]);

        const ws = (await load(data)).getWorksheet('Сводка');
        expect(ws?.getCell('A4').value).toBe('=1+1');
        expect(ws?.getCell('C4').value).toMatchObject({ formula: 'B2+B3' });
        const { rows } = await sheets.read(data, 'Сводка', 'A4:A4');
        expect(rows[0]?.[0]).toEqual({ kind: 'text', value: '=1+1' });
    });

    it('does not freeze when freezeHeader is false', async () => {
        const spec = SheetSpec.of({ name: 'S', header: ['a'], rows: [], freezeHeader: false });

        const ws = (await load(await sheets.create([spec]))).getWorksheet('S');

        const views = ws?.views as ExcelJS.WorksheetView[] | null | undefined;
        expect(views?.[0]?.state).not.toBe('frozen');
    });

    it('writes a range and keeps the rest', async () => {
        const data = await sheets.create([summary()]);

        const changed = await sheets.write(data, 'Сводка', 'A2', [
            [
                { kind: 'text', value: 'z' },
                { kind: 'number', value: 9 },
            ],
        ]);

        const { rows } = await sheets.read(changed, 'Сводка', 'A2:C3');
        expect(rows[0]?.slice(0, 2)).toEqual([
            { kind: 'text', value: 'z' },
            { kind: 'number', value: 9 },
        ]);
        expect(rows[1]?.[0]).toEqual({ kind: 'text', value: 'b' });
    });

    it('writes text that looks like a formula as text', async () => {
        const data = await sheets.create([summary()]);

        const changed = await sheets.write(data, 'Сводка', 'D1', [
            [{ kind: 'text', value: '=2+2' }],
        ]);

        const ws = (await load(changed)).getWorksheet('Сводка');
        expect(ws?.getCell('D1').value).toBe('=2+2');
    });

    it('rejects values that do not fit the range', async () => {
        const data = await sheets.create([summary()]);

        expect(
            await codeOf(
                sheets.write(data, 'Сводка', 'A1:A1', [
                    [
                        { kind: 'text', value: 'a' },
                        { kind: 'text', value: 'b' },
                    ],
                ]),
            ),
        ).toBe(WorkspaceErrorCode.InvalidSpec);
    });

    it('adds and removes sheets', async () => {
        const data = await sheets.create([summary()]);

        const added = await sheets.addSheet(
            data,
            SheetSpec.of({ name: 'Новый', header: ['x'], rows: [[1]] }),
        );
        expect((await sheets.inspect(added)).sheets.map((s) => s.name)).toEqual([
            'Сводка',
            'Новый',
        ]);

        const removed = await sheets.removeSheet(added, 'Сводка');
        expect((await sheets.inspect(removed)).sheets.map((s) => s.name)).toEqual(['Новый']);
    });

    it('rejects duplicate sheet, missing sheet and removing the last sheet', async () => {
        const data = await sheets.create([summary()]);

        expect(await codeOf(sheets.addSheet(data, summary()))).toBe(WorkspaceErrorCode.InvalidSpec);
        expect(await codeOf(sheets.removeSheet(data, 'Нет'))).toBe(WorkspaceErrorCode.NotFound);
        expect(await codeOf(sheets.removeSheet(data, 'Сводка'))).toBe(
            WorkspaceErrorCode.InvalidSpec,
        );
    });

    it('writes dates as real Excel dates and reads them back as dates', async () => {
        const port = new ExcelJsSpreadsheet();
        const created = await port.create([
            SheetSpec.of({
                name: 'Звонки',
                header: ['Дата', 'Время'],
                rows: [[{ date: '2026-11-23' }, { date: '2026-11-23T10:30:00Z' }]],
            }),
        ]);

        const wb = await load(created);
        const ws = wb.getWorksheet('Звонки');
        expect(ws?.getCell('A2').value).toBeInstanceOf(Date);
        expect(ws?.getCell('B2').value).toBeInstanceOf(Date);

        const read = await port.read(created, 'Звонки', 'A2:B2');
        expect(read.rows[0]).toEqual([
            { kind: 'date', value: '2026-11-23' },
            { kind: 'date', value: '2026-11-23T10:30:00.000Z' },
        ]);
    });
});
