import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { transferCachedValues } from '../../infrastructure/xlsx-cached-values';

type Cell = string | number | { formula: string; result?: ExcelJS.CellValue };

async function book(sheets: Record<string, Record<string, Cell>>): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    for (const [name, cells] of Object.entries(sheets)) {
        const ws = wb.addWorksheet(name);
        for (const [address, value] of Object.entries(cells)) {
            ws.getCell(address).value = value as ExcelJS.CellValue;
        }
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
}

async function parts(data: Buffer): Promise<Map<string, Buffer>> {
    const zip = await JSZip.loadAsync(data);
    const result = new Map<string, Buffer>();
    for (const [name, file] of Object.entries(zip.files)) {
        if (!file.dir) result.set(name, await file.async('nodebuffer'));
    }
    return result;
}

async function sheetXml(data: Buffer, path = 'xl/worksheets/sheet1.xml'): Promise<string> {
    const zip = await JSZip.loadAsync(data);
    return (await zip.file(path)?.async('string')) ?? '';
}

describe('transferCachedValues', () => {
    it('переносит числа, строки и булевы значения формул, остальные части байт-в-байт', async () => {
        const original = await book({
            Данные: {
                A1: 2,
                A2: 3,
                B1: { formula: 'SUM(A1:A2)' },
                B2: { formula: 'IF(A1>1,"да","нет")' },
                B3: { formula: 'A1>A2' },
            },
        });
        const recalculated = await book({
            Данные: {
                A1: 2,
                A2: 3,
                B1: { formula: 'SUM(A1:A2)', result: 5 },
                B2: { formula: 'IF(A1>1,"да","нет")', result: 'да' },
                B3: { formula: 'A1>A2', result: false },
            },
        });

        const { data, report } = await transferCachedValues(original, recalculated, 50);

        const xml = await sheetXml(data);
        expect(xml).toMatch(/<c r="B1"[^>]*><f>SUM\(A1:A2\)<\/f><v>5<\/v><\/c>/);
        expect(xml).toMatch(/<c r="B2"[^>]*t="str"[^>]*><f>[^<]*<\/f><v>да<\/v><\/c>/);
        expect(xml).toMatch(/<c r="B3"[^>]*t="b"[^>]*><f>A1&gt;A2<\/f><v>0<\/v><\/c>/);
        expect(report.status).toBe('success');
        expect(report.totalFormulas).toBe(3);
        expect(report.totalErrors).toBe(0);

        const before = await parts(original);
        const after = await parts(data);
        expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
        for (const [name, content] of before) {
            if (name.startsWith('xl/worksheets/') && name.endsWith('.xml')) continue;
            expect(after.get(name)?.equals(content), name).toBe(true);
        }
    });

    it('собирает ошибки с адресами Лист!A1 и ограничивает число адресов', async () => {
        const cells: Record<string, Cell> = {};
        const results: Record<string, Cell> = {};
        for (let row = 1; row <= 4; row += 1) {
            cells[`A${String(row)}`] = { formula: 'B1/C1' };
            results[`A${String(row)}`] = { formula: 'B1/C1', result: { error: '#DIV/0!' } };
        }
        cells.B1 = { formula: 'Нет!A1' };
        results.B1 = { formula: 'Нет!A1', result: { error: '#REF!' } };

        const { data, report } = await transferCachedValues(
            await book({ Итоги: cells }),
            await book({ Итоги: results }),
            2,
        );

        expect(report.status).toBe('errors_found');
        expect(report.totalErrors).toBe(5);
        expect(report.errors['#DIV/0!']).toEqual({
            count: 4,
            locations: ['Итоги!A1', 'Итоги!A2'],
            omitted: 2,
        });
        expect(report.errors['#REF!'].locations).toEqual(['Итоги!B1']);
        expect(await sheetXml(data)).toMatch(
            /<c r="A1"[^>]*t="e"[^>]*><f>[^<]*<\/f><v>#DIV\/0!<\/v><\/c>/,
        );
    });

    it('кладёт #NAME? у неподдерживаемых функций и внешних книг в notComputed, не в ошибки', async () => {
        const original = await book({
            S: {
                A1: { formula: '_xlfn.XLOOKUP(1,B1:B2,C1:C2)' },
                A2: { formula: "'[1]Лист1'!A1+1" },
                A3: { formula: 'NOSUCHFUNC(1)' },
                A4: { formula: '_xlfn._xlws.FILTER(B1:B2,C1:C2>0)' },
            },
        });
        const nameError = { error: '#NAME?' } as const;
        const recalculated = await book({
            S: {
                A1: { formula: '_xlfn.XLOOKUP(1,B1:B2,C1:C2)', result: nameError },
                A2: { formula: "'[1]Лист1'!A1+1", result: nameError },
                A3: { formula: 'NOSUCHFUNC(1)', result: nameError },
                A4: { formula: '_xlfn._xlws.FILTER(B1:B2,C1:C2>0)', result: nameError },
            },
        });

        const { report } = await transferCachedValues(original, recalculated, 50);

        expect(report.notComputed.map((n) => n.cell)).toEqual(['S!A1', 'S!A2', 'S!A4']);
        expect(report.notComputed[0]?.reason).toContain('XLOOKUP');
        expect(report.notComputed[1]?.reason).toContain('внешн');
        expect(report.errors['#NAME?'].locations).toEqual(['S!A3']);
        expect(report.totalFormulas).toBe(4);
    });

    it('сопоставляет листы по имени и не трогает ячейки без формул', async () => {
        const original = await book({
            Первый: { A1: 1 },
            Второй: { A1: 10, B1: { formula: 'A1*2' } },
        });
        const recalculated = await book({
            Первый: { A1: 1 },
            Второй: { A1: 10, B1: { formula: 'A1*2', result: 20 } },
        });

        const { data } = await transferCachedValues(original, recalculated, 50);

        expect(await sheetXml(data, 'xl/worksheets/sheet2.xml')).toMatch(/<f>A1\*2<\/f><v>20<\/v>/);
        expect(await sheetXml(data, 'xl/worksheets/sheet1.xml')).toBe(
            await sheetXml(original, 'xl/worksheets/sheet1.xml'),
        );
    });
});
