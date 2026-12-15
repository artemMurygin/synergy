/** Вид офисного файла: таблица, документ или презентация. */
export type OfficeFileKind = 'spreadsheet' | 'document' | 'presentation';

export const OfficeFileKind = {
    values: ['spreadsheet', 'document', 'presentation'] as const,
    is(value: unknown): value is OfficeFileKind {
        return (
            typeof value === 'string' &&
            (OfficeFileKind.values as readonly string[]).includes(value)
        );
    },
};
