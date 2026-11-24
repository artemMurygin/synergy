import { describe, expect, it } from 'vitest';
import { WorkspaceError } from './errors';
import { MAX_SHEET_COLUMNS, MAX_SHEET_NAME_LENGTH, MAX_SHEET_ROWS, SheetSpec } from './sheet-spec';

describe('SheetSpec.of', () => {
    it('builds a sheet with defaults', () => {
        const sheet = SheetSpec.of({
            name: 'Data',
            header: ['a', 'b'],
            rows: [
                [1, 'x'],
                [2, '=1'],
            ],
        });

        expect(sheet.name).toBe('Data');
        expect(sheet.header).toEqual(['a', 'b']);
        expect(sheet.rows[1]).toEqual([
            { kind: 'number', value: 2 },
            { kind: 'text', value: '=1' },
        ]);
        expect(sheet.freezeHeader).toBe(true);
        expect(sheet.columnWidths).toBeUndefined();
    });

    it('takes explicit formula cells', () => {
        const sheet = SheetSpec.of({ name: 'S', header: ['a'], rows: [[{ formula: 'A1+1' }]] });

        expect(sheet.rows[0]?.[0]).toEqual({ kind: 'formula', formula: 'A1+1' });
    });

    it('accepts a name of 31 characters and rejects 32', () => {
        expect(
            SheetSpec.of({ name: 'a'.repeat(MAX_SHEET_NAME_LENGTH), header: ['a'], rows: [] }),
        ).toBeDefined();
        expect(() =>
            SheetSpec.of({ name: 'a'.repeat(MAX_SHEET_NAME_LENGTH + 1), header: ['a'], rows: [] }),
        ).toThrow(WorkspaceError);
    });

    it.each(['', '  ', 'a/b', 'a:b', 'a*b', 'a?b', '[a]', 'a\\b', "'a"])(
        'rejects name %j',
        (name) => {
            expect(() => SheetSpec.of({ name, header: ['a'], rows: [] })).toThrow(WorkspaceError);
        },
    );

    it('limits rows per call', () => {
        const rows = Array.from({ length: MAX_SHEET_ROWS + 1 }, () => [1]);

        expect(() => SheetSpec.of({ name: 'S', header: ['a'], rows })).toThrow(WorkspaceError);
        expect(
            SheetSpec.of({ name: 'S', header: ['a'], rows: rows.slice(0, MAX_SHEET_ROWS) }).rows,
        ).toHaveLength(MAX_SHEET_ROWS);
    });

    it('limits columns in header and rows', () => {
        const wide = Array.from({ length: MAX_SHEET_COLUMNS + 1 }, (_, i) => `c${String(i)}`);

        expect(() => SheetSpec.of({ name: 'S', header: wide, rows: [] })).toThrow(WorkspaceError);
        expect(() => SheetSpec.of({ name: 'S', header: ['a'], rows: [wide.map(() => 1)] })).toThrow(
            WorkspaceError,
        );
    });

    it('requires a non-empty header', () => {
        expect(() => SheetSpec.of({ name: 'S', header: [], rows: [] })).toThrow(WorkspaceError);
    });

    it('validates column widths', () => {
        expect(
            SheetSpec.of({ name: 'S', header: ['a', 'b'], rows: [], columnWidths: [10, 20] })
                .columnWidths,
        ).toEqual([10, 20]);
        expect(() =>
            SheetSpec.of({ name: 'S', header: ['a'], rows: [], columnWidths: [0] }),
        ).toThrow(WorkspaceError);
        expect(() =>
            SheetSpec.of({ name: 'S', header: ['a'], rows: [], columnWidths: [10, 10] }),
        ).toThrow(WorkspaceError);
    });

    it('respects freezeHeader=false', () => {
        expect(
            SheetSpec.of({ name: 'S', header: ['a'], rows: [], freezeHeader: false }).freezeHeader,
        ).toBe(false);
    });
});
