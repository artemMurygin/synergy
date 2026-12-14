import { describe, expect, it } from 'vitest';
import { UnsupportedExportFormatError } from '../../../domain/errors';
import { GoogleFileKind } from '../../../domain/google/google-file-kind';

describe('GoogleFileKind', () => {
    it('отдаёт Google MIME', () => {
        expect(GoogleFileKind.googleMime('document')).toBe('application/vnd.google-apps.document');
        expect(GoogleFileKind.googleMime('spreadsheet')).toBe(
            'application/vnd.google-apps.spreadsheet',
        );
        expect(GoogleFileKind.googleMime('presentation')).toBe(
            'application/vnd.google-apps.presentation',
        );
    });

    it('отдаёт MIME импорта из docx/xlsx/pptx', () => {
        expect(GoogleFileKind.importMime('document')).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        expect(GoogleFileKind.importMime('spreadsheet')).toBe(
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        expect(GoogleFileKind.importMime('presentation')).toBe(
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        );
    });

    it('допустимые форматы экспорта по виду', () => {
        expect(GoogleFileKind.exportFormats('document')).toEqual(['docx', 'pdf']);
        expect(GoogleFileKind.exportFormats('spreadsheet')).toEqual(['xlsx']);
        expect(GoogleFileKind.exportFormats('presentation')).toEqual(['pptx', 'pdf']);
    });

    it('формат по умолчанию', () => {
        expect(GoogleFileKind.resolveFormat('document')).toBe('docx');
        expect(GoogleFileKind.resolveFormat('spreadsheet')).toBe('xlsx');
        expect(GoogleFileKind.resolveFormat('presentation')).toBe('pptx');
    });

    it('совместимый формат проходит, несовместимый — ошибка', () => {
        expect(GoogleFileKind.resolveFormat('presentation', 'pdf')).toBe('pdf');
        expect(() => GoogleFileKind.resolveFormat('spreadsheet', 'pdf')).toThrow(
            UnsupportedExportFormatError,
        );
        expect(() => GoogleFileKind.resolveFormat('document', 'pptx')).toThrow(
            UnsupportedExportFormatError,
        );
    });
});
