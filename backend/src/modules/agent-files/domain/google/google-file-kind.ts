import { UnsupportedExportFormatError } from '../errors';

export type GoogleFileKind = 'document' | 'spreadsheet' | 'presentation';
export type ExportFormat = 'docx' | 'xlsx' | 'pptx' | 'pdf';

const GOOGLE_MIME: Record<GoogleFileKind, string> = {
    document: 'application/vnd.google-apps.document',
    spreadsheet: 'application/vnd.google-apps.spreadsheet',
    presentation: 'application/vnd.google-apps.presentation',
};

const IMPORT_MIME: Record<GoogleFileKind, string> = {
    document: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    spreadsheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    presentation: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Первый формат списка — формат по умолчанию. */
const EXPORT_FORMATS: Record<GoogleFileKind, readonly ExportFormat[]> = {
    document: ['docx', 'pdf'],
    spreadsheet: ['xlsx'],
    presentation: ['pptx', 'pdf'],
};

const EXPORT_MIME: Record<ExportFormat, string> = {
    docx: IMPORT_MIME.document,
    xlsx: IMPORT_MIME.spreadsheet,
    pptx: IMPORT_MIME.presentation,
    pdf: 'application/pdf',
};

export const GoogleFileKind = {
    values: ['document', 'spreadsheet', 'presentation'] as const,
    is(value: unknown): value is GoogleFileKind {
        return typeof value === 'string' && value in GOOGLE_MIME;
    },
    googleMime: (kind: GoogleFileKind): string => GOOGLE_MIME[kind],
    importMime: (kind: GoogleFileKind): string => IMPORT_MIME[kind],
    exportMime: (format: ExportFormat): string => EXPORT_MIME[format],
    exportFormats: (kind: GoogleFileKind): readonly ExportFormat[] => EXPORT_FORMATS[kind],
    /** Формат по умолчанию или проверенный запрошенный; несовместимый — ошибка. */
    resolveFormat(kind: GoogleFileKind, format?: ExportFormat): ExportFormat {
        const allowed = EXPORT_FORMATS[kind];
        if (format === undefined) return allowed[0];
        if (!allowed.includes(format))
            throw new UnsupportedExportFormatError(
                `Формат ${format} недоступен для вида ${kind}. Допустимо: ${allowed.join(', ')}`,
            );
        return format;
    },
};
