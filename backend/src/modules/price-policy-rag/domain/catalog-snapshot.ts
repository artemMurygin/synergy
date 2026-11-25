import { z } from 'zod';
import { CATALOG_TABLE_NAMES, type CatalogTableName, type TableCounts } from './catalog-plan';
import { CatalogSnapshotDictionaryMismatchError } from './errors';

export const CATALOG_SNAPSHOT_FORMAT = 'catalog-snapshot';
export const CATALOG_SNAPSHOT_VERSION = 1;

export const CATALOG_DICTIONARY_TABLES = [
    'program_levels',
    'study_formats',
    'admission_bases',
    'course_kinds',
] as const;

export type CatalogDictionaryTable = (typeof CATALOG_DICTIONARY_TABLES)[number];

/** Колонки таблиц каталога со ссылкой на справочник: id справочника переносится по коду. */
export const DICTIONARY_TABLE_BY_COLUMN: Readonly<Record<string, CatalogDictionaryTable>> = {
    program_level_id: 'program_levels',
    study_format_id: 'study_formats',
    admission_base_id: 'admission_bases',
    course_kind_id: 'course_kinds',
};

const dictionaryEntrySchema = z.object({ id: z.number().int(), code: z.string().min(1) });
const snapshotRowSchema = z.record(z.string(), z.unknown());

export type CatalogDictionaryEntry = z.infer<typeof dictionaryEntrySchema>;
export type CatalogSnapshotRow = z.infer<typeof snapshotRowSchema>;

export const catalogSnapshotSchema = z.object({
    format: z.literal(CATALOG_SNAPSHOT_FORMAT),
    version: z.literal(CATALOG_SNAPSHOT_VERSION),
    exportedAt: z.string(),
    hasEmbeddings: z.boolean(),
    dictionaries: z.record(z.enum(CATALOG_DICTIONARY_TABLES), z.array(dictionaryEntrySchema)),
    tables: z.record(z.enum(CATALOG_TABLE_NAMES), z.array(snapshotRowSchema)),
});

export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>;

export function countSnapshotRows(snapshot: CatalogSnapshot): TableCounts {
    const counts: Record<CatalogTableName, number> = {
        organisation: 0,
        qualification_project: 0,
        program_info: 0,
        programs: 0,
        program_offers: 0,
        offer_prices: 0,
        program_exams: 0,
        course_info: 0,
        courses: 0,
        course_offers: 0,
        course_prices: 0,
        search_documents: 0,
    };
    for (const table of CATALOG_TABLE_NAMES) counts[table] = snapshot.tables[table].length;
    return counts;
}

export type DictionaryIdsByCode = Readonly<
    Record<CatalogDictionaryTable, ReadonlyMap<string, number>>
>;

/** Переводит id справочников строк снимка в id целевой БД через коды; неизвестный код — ошибка. */
export function remapSnapshotDictionaryIds(
    snapshot: CatalogSnapshot,
    targetIds: DictionaryIdsByCode,
): CatalogSnapshot {
    const targetIdBySourceId = new Map<CatalogDictionaryTable, Map<number, number>>();
    for (const dictionary of CATALOG_DICTIONARY_TABLES) {
        const idMap = new Map<number, number>();
        for (const entry of snapshot.dictionaries[dictionary]) {
            const targetId = targetIds[dictionary].get(entry.code);
            if (targetId === undefined) {
                throw new CatalogSnapshotDictionaryMismatchError(dictionary, entry.code);
            }
            idMap.set(entry.id, targetId);
        }
        targetIdBySourceId.set(dictionary, idMap);
    }
    const remapRow = (row: CatalogSnapshotRow): CatalogSnapshotRow => {
        const remapped: Record<string, unknown> = { ...row };
        for (const [column, dictionary] of Object.entries(DICTIONARY_TABLE_BY_COLUMN)) {
            const sourceId = row[column];
            if (typeof sourceId !== 'number') continue;
            const targetId = targetIdBySourceId.get(dictionary)?.get(sourceId);
            if (targetId === undefined) {
                throw new CatalogSnapshotDictionaryMismatchError(
                    dictionary,
                    `id ${String(sourceId)}`,
                );
            }
            remapped[column] = targetId;
        }
        return remapped;
    };
    const tables: Record<CatalogTableName, CatalogSnapshotRow[]> = { ...snapshot.tables };
    for (const table of CATALOG_TABLE_NAMES) tables[table] = snapshot.tables[table].map(remapRow);
    return { ...snapshot, tables };
}
