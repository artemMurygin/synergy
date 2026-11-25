import { describe, expect, it } from 'vitest';
import {
    CATALOG_SNAPSHOT_FORMAT,
    CATALOG_SNAPSHOT_VERSION,
    remapSnapshotDictionaryIds,
    type CatalogSnapshot,
} from './catalog-snapshot';
import { CatalogSnapshotDictionaryMismatchError } from './errors';

function snapshotWith(tables: Partial<CatalogSnapshot['tables']>): CatalogSnapshot {
    return {
        format: CATALOG_SNAPSHOT_FORMAT,
        version: CATALOG_SNAPSHOT_VERSION,
        exportedAt: '2026-11-25T00:00:00.000Z',
        hasEmbeddings: true,
        dictionaries: {
            program_levels: [{ id: 4, code: 'СПО' }],
            study_formats: [{ id: 1, code: 'pko' }],
            admission_bases: [{ id: 2, code: 'grade11' }],
            course_kinds: [{ id: 1, code: 'ПП' }],
        },
        tables: {
            organisation: [],
            qualification_project: [],
            program_info: [],
            programs: [],
            program_offers: [],
            offer_prices: [],
            program_exams: [],
            course_info: [],
            courses: [],
            course_offers: [],
            course_prices: [],
            search_documents: [],
            ...tables,
        },
    };
}

const targetIds = {
    program_levels: new Map([['СПО', 40]]),
    study_formats: new Map([['pko', 10]]),
    admission_bases: new Map([['grade11', 20]]),
    course_kinds: new Map([['ПП', 30]]),
};

describe('remapSnapshotDictionaryIds', () => {
    it('переводит id справочников по кодам, null и прочие колонки не трогает', () => {
        const snapshot = snapshotWith({
            programs: [{ id: 'p1', program_level_id: 4, notes: null }],
            program_offers: [{ id: 'o1', study_format_id: 1, admission_base_id: null }],
            courses: [{ id: 'c1', course_kind_id: 1 }],
        });

        const remapped = remapSnapshotDictionaryIds(snapshot, targetIds);

        expect(remapped.tables.programs).toEqual([{ id: 'p1', program_level_id: 40, notes: null }]);
        expect(remapped.tables.program_offers).toEqual([
            { id: 'o1', study_format_id: 10, admission_base_id: null },
        ]);
        expect(remapped.tables.courses).toEqual([{ id: 'c1', course_kind_id: 30 }]);
        expect(snapshot.tables.programs[0].program_level_id).toBe(4);
    });

    it('кода из снимка нет в БД — ошибка', () => {
        const snapshot = snapshotWith({});
        const missing = { ...targetIds, course_kinds: new Map<string, number>() };

        expect(() => remapSnapshotDictionaryIds(snapshot, missing)).toThrow(
            CatalogSnapshotDictionaryMismatchError,
        );
    });

    it('строка ссылается на id, которого нет в справочниках снимка — ошибка', () => {
        const snapshot = snapshotWith({ programs: [{ id: 'p1', program_level_id: 99 }] });

        expect(() => remapSnapshotDictionaryIds(snapshot, targetIds)).toThrow(
            CatalogSnapshotDictionaryMismatchError,
        );
    });
});
