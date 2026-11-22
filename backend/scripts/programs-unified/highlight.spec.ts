import { describe, expect, it } from 'vitest';
import { HIGHLIGHT_COLORS, highlightCommand, type RgbColor, type RowHighlightGateway } from './highlight';
import type { SheetGrid } from './sheet-merge';
import { SUMMARY } from './summary-table';

class FakeGateway implements RowHighlightGateway {
    calls: { sheet: string; rows: readonly number[]; color: RgbColor }[] = [];
    constructor(private readonly ids: string[]) {}

    async readGrid(): Promise<SheetGrid> {
        const header = Array.from({ length: SUMMARY.firstDataRow - 1 }, () => [{ value: 'шапка' }]);
        return { rows: [...header, ...this.ids.map((id) => [{ value: id }, { value: 'x' }])] };
    }

    async highlightRows(sheet: string, rows: readonly number[], color: RgbColor): Promise<void> {
        this.calls.push({ sheet, rows, color });
    }
}

describe('highlightCommand', () => {
    it('находит строки по ID в колонке A и заливает их на листе программ', async () => {
        const gateway = new FakeGateway(['ПРГ-0001', 'ПРГ-0002', 'ПРГ-0003']);
        const report = await highlightCommand(gateway, { programs: ['ПРГ-0003', 'ПРГ-0001'], color: 'yellow', dryRun: false });
        expect(report.rows).toEqual([{ programId: 'ПРГ-0003', row: 8 }, { programId: 'ПРГ-0001', row: 6 }]);
        expect(gateway.calls).toEqual([{ sheet: SUMMARY.programsSheet, rows: [8, 6], color: HIGHLIGHT_COLORS.yellow }]);
    });

    it('--dry-run: только план, без записи', async () => {
        const gateway = new FakeGateway(['ПРГ-0001']);
        const report = await highlightCommand(gateway, { programs: ['ПРГ-0001'], color: 'yellow', dryRun: true });
        expect(report.rows).toEqual([{ programId: 'ПРГ-0001', row: 6 }]);
        expect(gateway.calls).toHaveLength(0);
    });

    it('не найденный или повторяющийся ID и неизвестный цвет останавливают заливку', async () => {
        const gateway = new FakeGateway(['ПРГ-0001', 'ПРГ-0002', 'ПРГ-0002']);
        await expect(highlightCommand(gateway, { programs: ['ПРГ-0001', 'ПРГ-0009'], color: 'yellow', dryRun: false })).rejects.toThrow(/ПРГ-0009/);
        await expect(highlightCommand(gateway, { programs: ['ПРГ-0002'], color: 'yellow', dryRun: false })).rejects.toThrow(/дважды/);
        await expect(highlightCommand(gateway, { programs: ['ПРГ-0001'], color: 'red', dryRun: false })).rejects.toThrow(/--color/);
        expect(gateway.calls).toHaveLength(0);
    });
});
