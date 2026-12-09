import { describe, expect, it } from 'vitest';
import { InvalidSheetLinkError } from '../../domain/errors';
import { SheetLink } from '../../domain/sheet-link';

describe('SheetLink', () => {
    it('extracts gid from the hash', () => {
        const link = SheetLink.parse(
            'https://docs.google.com/spreadsheets/d/1AbC_-xyz/edit#gid=243682488',
        );
        expect(link.spreadsheetId).toBe('1AbC_-xyz');
        expect(link.gid).toBe(243682488);
    });

    it('extracts gid from the query', () => {
        const link = SheetLink.parse(
            'https://docs.google.com/spreadsheets/d/1AbC/edit?gid=7&usp=sharing',
        );
        expect(link.gid).toBe(7);
    });

    it('returns null gid when absent', () => {
        expect(SheetLink.parse('https://docs.google.com/spreadsheets/d/1AbC/edit').gid).toBeNull();
    });

    it('accepts gid=0', () => {
        expect(SheetLink.parse('https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0').gid).toBe(
            0,
        );
    });

    it.each([
        'https://example.com/spreadsheets/d/1AbC/edit',
        'https://docs.google.com/document/d/1AbC/edit',
        'not a url',
        '',
    ])('rejects %j', (url) => {
        expect(() => SheetLink.parse(url)).toThrow(InvalidSheetLinkError);
    });
});
