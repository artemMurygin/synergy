/** Вид офисного файла: таблица, документ или презентация. */
export type OfficeFileKind = 'spreadsheet' | 'document' | 'presentation';

const BY_EXTENSION: Readonly<Record<string, OfficeFileKind>> = {
    xlsx: 'spreadsheet',
    docx: 'document',
    pptx: 'presentation',
};

export const OfficeFileKind = {
    values: ['spreadsheet', 'document', 'presentation'] as const,
    is(value: unknown): value is OfficeFileKind {
        return (
            typeof value === 'string' &&
            (OfficeFileKind.values as readonly string[]).includes(value)
        );
    },
    /** Вид по расширению xlsx/docx/pptx (регистр не важен), для прочих файлов `null`. */
    fromFileName(fileName: string): OfficeFileKind | null {
        const dot = fileName.lastIndexOf('.');
        if (dot < 0) return null;
        return BY_EXTENSION[fileName.slice(dot + 1).toLowerCase()] ?? null;
    },
};
