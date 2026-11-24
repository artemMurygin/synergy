import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { ExcelJsSpreadsheet } from './exceljs-spreadsheet';

async function book(build: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    build(wb);
    return Buffer.from(await wb.xlsx.writeBuffer());
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('ExcelJsSpreadsheet read', () => {
    const sheets = new ExcelJsSpreadsheet();

    it('inspect returns sheets with sizes and hidden marks', async () => {
        const data = await book((wb) => {
            const a = wb.addWorksheet('Данные');
            a.addRows([
                [1, 2, 3],
                [4, 5, 6],
            ]);
            wb.addWorksheet('Пустой');
            wb.addWorksheet('Скрытый', { state: 'hidden' }).addRow(['x']);
        });

        expect(await sheets.inspect(data)).toEqual({
            sheets: [
                { name: 'Данные', rows: 2, columns: 3, hidden: false },
                { name: 'Пустой', rows: 0, columns: 0, hidden: false },
                { name: 'Скрытый', rows: 1, columns: 1, hidden: true },
            ],
        });
    });

    it('reads a range by value types', async () => {
        const data = await book((wb) => {
            const ws = wb.addWorksheet('S');
            ws.addRow(['name', 'qty', 'ok']);
            ws.addRow(['a', 5, true]);
            ws.addRow(['b', null, false]);
        });

        const result = await sheets.read(data, 'S', 'A2:C3');

        expect(result).toEqual({
            rows: [
                [
                    { kind: 'text', value: 'a' },
                    { kind: 'number', value: 5 },
                    { kind: 'boolean', value: true },
                ],
                [
                    { kind: 'text', value: 'b' },
                    { kind: 'empty' },
                    { kind: 'boolean', value: false },
                ],
            ],
        });
    });

    it('returns computed value of a formula, or formula text when absent', async () => {
        const data = await book((wb) => {
            const ws = wb.addWorksheet('S');
            ws.getCell('A1').value = 1;
            ws.getCell('B1').value = 2;
            ws.getCell('C1').value = { formula: 'A1+B1', result: 3 };
            ws.getCell('D1').value = { formula: 'SUM(A1:B1)' };
        });

        const { rows } = await sheets.read(data, 'S');

        expect(rows[0]?.[2]).toEqual({ kind: 'number', value: 3 });
        expect(rows[0]?.[3]).toEqual({ kind: 'formula', formula: 'SUM(A1:B1)' });
    });

    it('keeps merged value only in the top-left cell', async () => {
        const data = await book((wb) => {
            const ws = wb.addWorksheet('S');
            ws.getCell('A1').value = 'title';
            ws.mergeCells('A1:C1');
        });

        const { rows } = await sheets.read(data, 'S');

        expect(rows[0]).toEqual([
            { kind: 'text', value: 'title' },
            { kind: 'empty' },
            { kind: 'empty' },
        ]);
    });

    it('limits the answer and returns the range to continue', async () => {
        const data = await book((wb) => {
            const ws = wb.addWorksheet('S');
            for (let r = 1; r <= 10; r += 1) ws.addRow([r, r * 2]);
        });

        const first = await sheets.read(data, 'S', undefined, 6);

        expect(first.rows).toHaveLength(3);
        expect(first.nextRange).toBe('A4:B10');

        const second = await sheets.read(data, 'S', first.nextRange, 6);
        expect(second.rows[0]?.[0]).toEqual({ kind: 'number', value: 4 });
        expect(second.nextRange).toBe('A7:B10');

        const last = await sheets.read(data, 'S', 'A7:B10', 100);
        expect(last.nextRange).toBeUndefined();
        expect(last.rows).toHaveLength(4);
    });

    it('fails for a missing sheet and a bad range', async () => {
        const data = await book((wb) => wb.addWorksheet('S').addRow([1]));

        expect(await codeOf(sheets.read(data, 'Nope'))).toBe(WorkspaceErrorCode.NotFound);
        expect(await codeOf(sheets.read(data, 'S', 'zzz'))).toBe(WorkspaceErrorCode.InvalidSpec);
    });

    it('recognises a password-protected file (OLE container)', async () => {
        const ole = Buffer.concat([
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
            Buffer.alloc(512),
        ]);

        expect(await codeOf(sheets.inspect(ole))).toBe(WorkspaceErrorCode.PasswordProtected);
    });

    it('recognises a corrupted file', async () => {
        expect(await codeOf(sheets.inspect(Buffer.from('not a zip at all')))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
        expect(await codeOf(sheets.inspect(Buffer.from('PK\u0003\u0004garbage')))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
    });
});
