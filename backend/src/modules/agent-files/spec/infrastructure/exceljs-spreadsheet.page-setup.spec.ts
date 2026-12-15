import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { SheetSpec } from '../../domain/sheet-spec';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';

function sheet(columns: number, name = 'Данные'): SheetSpec {
    const header = Array.from({ length: columns }, (_, i) => `Столбец ${String(i + 1)}`);
    return SheetSpec.of({ name, header, rows: [header.map((_, i) => String(i))] });
}

async function pageSetupOf(buffer: Uint8Array, name: string): Promise<Partial<ExcelJS.PageSetup>> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Uint8Array.from(buffer).buffer);
    const ws = wb.getWorksheet(name);
    if (ws === undefined) throw new Error('нет листа');
    return ws.pageSetup;
}

describe('ExcelJsSpreadsheet: настройки печати при создании', () => {
    const adapter = new ExcelJsSpreadsheet();

    it('уместить по ширине на одну страницу, высота не ограничена', async () => {
        const setup = await pageSetupOf(await adapter.create([sheet(3)]), 'Данные');
        expect(setup.fitToPage).toBe(true);
        expect(setup.fitToWidth).toBe(1);
        expect(setup.fitToHeight).toBe(0);
    });

    it('до 6 столбцов включительно — книжная ориентация', async () => {
        const setup = await pageSetupOf(await adapter.create([sheet(6)]), 'Данные');
        expect(setup.orientation).toBe('portrait');
    });

    it('больше 6 столбцов — альбомная ориентация', async () => {
        const setup = await pageSetupOf(await adapter.create([sheet(7)]), 'Данные');
        expect(setup.orientation).toBe('landscape');
    });

    it('addSheet применяет те же настройки', async () => {
        const base = await adapter.create([sheet(2)]);
        const out = await adapter.addSheet(base, sheet(8, 'Второй'));
        const setup = await pageSetupOf(out, 'Второй');
        expect(setup.orientation).toBe('landscape');
        expect(setup.fitToWidth).toBe(1);
    });
});
