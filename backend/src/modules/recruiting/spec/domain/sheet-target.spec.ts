import { describe, expect, it } from 'vitest';
import { InvalidSheetTargetError } from '../../domain/errors';
import { SheetTarget } from '../../domain/sheet-target';

const base = {
    spreadsheetId: 'abc',
    sheetId: 243682488,
    sheetTitle: 'Лист1',
    linkColumn: 'B',
    summaryColumn: 'C',
    createHeaders: false,
};

describe('SheetTarget', () => {
    it('creates with valid columns', () => {
        expect(SheetTarget.create(base).linkColumn).toBe('B');
        expect(
            SheetTarget.create({ ...base, linkColumn: 'ZZ', summaryColumn: 'AA' }).linkColumn,
        ).toBe('ZZ');
    });

    it.each(['', '1', 'a', 'AAA', 'A1'])('rejects column %j', (column) => {
        expect(() => SheetTarget.create({ ...base, linkColumn: column })).toThrow(
            InvalidSheetTargetError,
        );
    });

    it('rejects identical columns', () => {
        expect(() => SheetTarget.create({ ...base, summaryColumn: 'B' })).toThrow(
            InvalidSheetTargetError,
        );
    });

    it('rejects empty spreadsheetId', () => {
        expect(() => SheetTarget.create({ ...base, spreadsheetId: '' })).toThrow(
            InvalidSheetTargetError,
        );
    });
});
