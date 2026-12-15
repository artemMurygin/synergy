import { describe, expect, it } from 'vitest';
import { OfficeFileKind } from '../../../domain/verification/office-file-kind';

describe('OfficeFileKind.fromFileName', () => {
    it.each([
        ['report.xlsx', 'spreadsheet'],
        ['Договор.DOCX', 'document'],
        ['deck.Pptx', 'presentation'],
        ['a.b.c.docx', 'document'],
    ])('%s -> %s', (name, kind) => {
        expect(OfficeFileKind.fromFileName(name)).toBe(kind);
    });

    it.each(['notes.txt', 'data.csv', 'old.doc', 'noext', 'xlsx', 'a.xlsx.bak'])(
        '%s -> null',
        (name) => {
            expect(OfficeFileKind.fromFileName(name)).toBeNull();
        },
    );
});
