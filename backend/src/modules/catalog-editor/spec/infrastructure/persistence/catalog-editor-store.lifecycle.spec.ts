import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CourseFields, ProgramFields } from '../../../domain/catalog-record';
import { applyCatalogEdit } from '../../../domain/catalog-edit';
import { CatalogEditValidationError } from '../../../domain/errors';
import { catalogDictionariesFromSeed } from '../../../../price-policy-rag/domain/catalog-dictionaries';
import { RecordVersion } from '../../../domain/record-version';
import {
    createTestDb,
    hasDb,
    seedCatalog,
    type SeededCatalog,
    type TestDb,
} from './catalog-editor-db.fixtures';

const PROGRAM: ProgramFields = {
    specialization: 'Новая программа',
    direction: null,
    profile: null,
    faculty: null,
    directionCode: null,
    level: 'БАК',
    governmentSupport: false,
    organisationId: null,
    qualificationDiploma: null,
    presentation: null,
    curriculum: null,
    notes: null,
};
const COURSE: CourseFields = {
    name: 'Новый курс',
    direction: null,
    courseKind: 'ДПО',
    organisationId: null,
    document: null,
    presentation: null,
    curriculum: null,
    notes: null,
};

describe.skipIf(!hasDb)('CatalogEditorStore: создание и удаление записей', () => {
    let db: TestDb;
    let seed: SeededCatalog;

    beforeAll(async () => {
        db = await createTestDb('ce_store_life');
    }, 120_000);
    afterAll(async () => {
        await db.close();
    });
    beforeEach(async () => {
        seed = await seedCatalog(db.client);
    });

    it('maxSourceId: максимум по числу, пусто - null', async () => {
        await db.client.query(
            `INSERT INTO programs (source_id, specialization) VALUES ('ПРГ-0009', 'a'), ('ПРГ-0010', 'b'), ('ПРГ-0002', 'c')`,
        );
        expect(await db.store.inTransaction((tx) => tx.maxSourceId('program'))).toBe('ПРГ-0010');
        await db.client.query(`TRUNCATE catalog_editor_marks, courses CASCADE`);
        expect(await db.store.inTransaction((tx) => tx.maxSourceId('course'))).toBeNull();
    });

    it('maxSourceId учитывает отметки удалённых записей: номер не выдаётся повторно', async () => {
        await db.client.query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by, is_deleted)
             VALUES ('program', 'ПРГ-0020', 3, now(), $1, true)`,
            [seed.userId],
        );
        expect(await db.store.inTransaction((tx) => tx.maxSourceId('program'))).toBe('ПРГ-0020');
    });

    it('insertRecord с несуществующей организацией или проектом - ошибка валидации по полю', async () => {
        const missing = '00000000-0000-0000-0000-000000000000';
        await expect(
            db.store.inTransaction((tx) =>
                tx.insertRecord('program', { ...PROGRAM, organisationId: missing }, null),
            ),
        ).rejects.toMatchObject({
            fieldErrors: { organisationId: expect.stringContaining('организац') as string },
        });
        await expect(
            db.store.inTransaction((tx) => tx.insertRecord('program', PROGRAM, null, missing)),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
    });

    it('applyChange с несуществующей организацией - ошибка валидации, а не FK 23503', async () => {
        const missing = '00000000-0000-0000-0000-000000000000';
        await expect(
            db.store.inTransaction(async (tx) => {
                const record = await tx.loadRecordForUpdate('ПРГ-0001');
                if (record === null) throw new Error('нет записи');
                const change = applyCatalogEdit(
                    record,
                    {
                        type: 'update-record',
                        expectedVersion: 1,
                        fields: { organisationId: missing },
                    },
                    catalogDictionariesFromSeed(),
                );
                await tx.applyChange(record, change);
            }),
        ).rejects.toMatchObject({
            fieldErrors: { organisationId: expect.stringContaining('организац') as string },
        });
    });

    it('общее описание: правка и удаление одной записи не задевают другую', async () => {
        const infoId = (
            await db.client.query<{ id: string }>(`SELECT program_info_id AS id FROM programs`)
        ).rows[0].id;
        await db.client.query(
            `INSERT INTO programs (source_id, specialization, program_info_id) VALUES ('ПРГ-0002', 'b', $1)`,
            [infoId],
        );
        await db.store.inTransaction(async (tx) => {
            const record = await tx.loadRecordForUpdate('ПРГ-0001');
            if (record === null) throw new Error('нет записи');
            const change = applyCatalogEdit(
                record,
                { type: 'update-record', expectedVersion: 1, info: { about: 'только у первой' } },
                catalogDictionariesFromSeed(),
            );
            await tx.applyChange(record, change);
        });
        const aboutOf = async (sourceId: string): Promise<string | null> =>
            (
                await db.client.query<{ about: string | null }>(
                    `SELECT i.about FROM programs p JOIN program_info i ON i.id = p.program_info_id
                     WHERE p.source_id = $1`,
                    [sourceId],
                )
            ).rows[0].about;
        expect(await aboutOf('ПРГ-0001')).toBe('только у первой');
        expect(await aboutOf('ПРГ-0002')).not.toBe('только у первой');

        await db.client.query(
            `UPDATE programs SET program_info_id = $1 WHERE source_id = 'ПРГ-0002'`,
            [infoId],
        );
        await db.client.query(
            `UPDATE programs SET program_info_id = $1 WHERE source_id = 'ПРГ-0001'`,
            [infoId],
        );
        await db.store.inTransaction(async (tx) => {
            const record = await tx.loadRecordForUpdate('ПРГ-0001');
            if (record === null) throw new Error('нет записи');
            await tx.deleteRecord(record);
        });
        expect(await aboutOf('ПРГ-0002')).not.toBeNull();
    });

    it('insertRecord программы: source_id max+1, описание при непустом разделе, версия 1', async () => {
        const record = await db.store.inTransaction((tx) =>
            tx.insertRecord(
                'program',
                PROGRAM,
                { about: 'описание', teachers: '  ' },
                seed.projectId,
            ),
        );
        expect(record.sourceId).toBe('ПРГ-0002');
        expect(record.version.value).toBe(1);
        expect(record.fields).toMatchObject({ specialization: 'Новая программа', level: 'БАК' });
        expect(record.qualificationProjectId).toBe(seed.projectId);
        expect(record.info?.sections.about).toBe('описание');
        expect(record.offers).toEqual([]);
    });

    it('insertRecord курса без описания: info = null, source_id КРС-0002', async () => {
        const record = await db.store.inTransaction((tx) =>
            tx.insertRecord('course', COURSE, null),
        );
        expect(record.sourceId).toBe('КРС-0002');
        expect(record.info).toBeNull();
        expect(record.fields).toMatchObject({ name: 'Новый курс', courseKind: 'ДПО' });
    });

    it('insertRecord без записей начинает с 0001', async () => {
        await db.client.query(`TRUNCATE programs CASCADE`);
        const record = await db.store.inTransaction((tx) =>
            tx.insertRecord('program', PROGRAM, null),
        );
        expect(record.sourceId).toBe('ПРГ-0001');
    });

    it('два параллельных создания получают разные source_id', async () => {
        const create = (): Promise<string> =>
            db.store.inTransaction(async (tx) => {
                const record = await tx.insertRecord('program', PROGRAM, null);
                await new Promise((r) => setTimeout(r, 100));
                return record.sourceId;
            });
        const ids = await Promise.all([create(), create(), create()]);
        expect(new Set(ids).size).toBe(3);
        expect([...ids].sort()).toEqual(['ПРГ-0002', 'ПРГ-0003', 'ПРГ-0004']);
    });

    it('deleteRecord программы: нет ни записи, ни вариантов, цен, испытаний, документа, описания', async () => {
        await db.client.query(
            `INSERT INTO search_documents (owner_type, owner_id, summary, content_hash)
             VALUES ('program', $1, 's', 'h')`,
            [seed.programId],
        );
        await db.store.inTransaction(async (tx) => {
            const record = await tx.loadRecordForUpdate('ПРГ-0001');
            if (record === null) throw new Error('нет записи');
            await tx.deleteRecord(record);
            await tx.bumpMark(
                'program',
                'ПРГ-0001',
                RecordVersion.initial(),
                { userId: seed.userId },
                new Date(),
                true,
            );
        });
        const count = async (table: string): Promise<number> =>
            (await db.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`))
                .rows[0].n;
        expect(await count('programs')).toBe(0);
        expect(await count('program_offers')).toBe(0);
        expect(await count('offer_prices')).toBe(0);
        expect(await count('program_exams')).toBe(0);
        expect(await count('program_info')).toBe(0);
        expect(
            (
                await db.client.query(`SELECT 1 FROM search_documents WHERE owner_id = $1`, [
                    seed.programId,
                ])
            ).rowCount,
        ).toBe(0);
        // Курс не тронут.
        expect(await count('courses')).toBe(1);
        const mark = await db.client.query(
            `SELECT version, is_deleted FROM catalog_editor_marks WHERE entity_key = 'ПРГ-0001'`,
        );
        expect(mark.rows).toEqual([{ version: 2, is_deleted: true }]);
        expect(await db.store.inTransaction((tx) => tx.loadRecordForUpdate('ПРГ-0001'))).toBeNull();
    });

    it('deleteRecord курса: варианты, цены, документ и описание удалены', async () => {
        await db.client.query(
            `INSERT INTO search_documents (owner_type, owner_id, summary, content_hash)
             VALUES ('course', $1, 's', 'h')`,
            [seed.courseId],
        );
        await db.store.inTransaction(async (tx) => {
            const record = await tx.loadRecordForUpdate('КРС-0001');
            if (record === null) throw new Error('нет записи');
            await tx.deleteRecord(record);
        });
        for (const table of [
            'courses',
            'course_offers',
            'course_prices',
            'course_info',
            'search_documents',
        ]) {
            const n = (
                await db.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)
            ).rows[0].n;
            expect(n, table).toBe(0);
        }
        expect((await db.client.query(`SELECT 1 FROM programs`)).rowCount).toBe(1);
    });
});
