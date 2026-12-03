import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    createTestDb,
    hasDb,
    seedCatalog,
    type SeededCatalog,
    type TestDb,
} from './catalog-editor-db.fixtures';

describe.skipIf(!hasDb)('CatalogEditorStore: loadRecordForUpdate и readDictionaries', () => {
    let db: TestDb;
    let seed: SeededCatalog;

    beforeAll(async () => {
        db = await createTestDb('ce_store_load');
    }, 120_000);
    afterAll(async () => {
        await db.close();
    });
    beforeEach(async () => {
        seed = await seedCatalog(db.client);
    });

    it('программа: поля, варианты с ценами, испытания, описание и версия 1 без отметки', async () => {
        const record = await db.store.inTransaction((tx) => tx.loadRecordForUpdate('ПРГ-0001'));
        expect(record).not.toBeNull();
        if (record === null) return;
        expect(record.ownerType).toBe('program');
        expect(record.ownerId).toBe(seed.programId);
        expect(record.version.value).toBe(1);
        expect(record.mark).toMatchObject({
            entityType: 'program',
            entityKey: 'ПРГ-0001',
            updatedAt: null,
            isDeleted: false,
        });
        expect(record.fields).toEqual({
            specialization: 'Клиническая психология',
            direction: 'Психология',
            profile: null,
            faculty: null,
            directionCode: '37.03.01',
            level: 'БАК',
            governmentSupport: true,
            organisationId: seed.orgId,
            qualificationDiploma: null,
            presentation: null,
            curriculum: null,
            notes: 'заметка',
        });
        expect(record.qualificationProjectId).toBe(seed.projectId);
        expect(record.info?.id).toBe(seed.programInfoId);
        expect(record.info?.sections.about).toBe('о программе');
        expect(record.info?.sections.teachers).toBe('преподаватели');
        expect(record.info?.sections.goals).toBeNull();
        expect(record.offers).toHaveLength(2);
        const offer = record.offers.find((o) => o.id === seed.programOfferId);
        expect(offer).toMatchObject({
            studyFormatCode: 'pko',
            admissionBaseCode: 'grade11',
            tariff: null,
            duration: '4 года',
            hours: null,
        });
        expect(offer?.prices.map((p) => [p.period, p.kind, p.amount.rubles])).toEqual([
            ['first_year', 'standard', 82404.5],
            ['next_years', 'standard', 90000],
        ]);
        expect(record.exams).toEqual([
            {
                id: seed.examId,
                admissionBaseCode: 'grade11',
                kind: 'required',
                text: 'Русский язык',
            },
        ]);
    });

    it('курс: поля, вариант с тарифом и часами, цена, описание', async () => {
        const record = await db.store.inTransaction((tx) => tx.loadRecordForUpdate('КРС-0001'));
        expect(record).not.toBeNull();
        if (record === null) return;
        expect(record.ownerType).toBe('course');
        expect(record.ownerId).toBe(seed.courseId);
        expect(record.version.value).toBe(1);
        expect(record.fields).toMatchObject({
            name: 'Python',
            direction: 'IT',
            organisationId: seed.orgId,
        });
        expect(record.info?.id).toBe(seed.courseInfoId);
        expect(record.info?.sections.about).toBe('о курсе');
        expect(record.exams).toEqual([]);
        expect(record.offers).toHaveLength(1);
        expect(record.offers[0]).toMatchObject({
            id: seed.courseOfferId,
            tariff: 'default',
            studyFormatCode: 'course_do',
            hours: 72,
            duration: '3 месяца',
        });
        expect(record.offers[0].prices.map((p) => [p.id, p.kind, p.amount.rubles])).toEqual([
            [seed.coursePriceId, 'full', 15000.5],
        ]);
    });

    it('неизвестный source_id даёт null', async () => {
        const record = await db.store.inTransaction((tx) => tx.loadRecordForUpdate('ПРГ-9999'));
        expect(record).toBeNull();
    });

    it('версия берётся из отметки, если она есть', async () => {
        await db.client.query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by)
             VALUES ('program', 'ПРГ-0001', 4, now(), $1)`,
            [seed.userId],
        );
        const record = await db.store.inTransaction((tx) => tx.loadRecordForUpdate('ПРГ-0001'));
        expect(record?.version.value).toBe(4);
        expect(record?.mark.updatedBy).toBe(seed.userId);
        expect(record?.mark.updatedAt).toBeInstanceOf(Date);
    });

    it('readDictionaries читает справочники без кеша', async () => {
        const before = await db.store.inTransaction((tx) => tx.readDictionaries());
        expect(before.codes.programLevels).toContain('БАК');
        await db.client.query(`UPDATE program_levels SET name = 'Бакалавр X' WHERE code = 'БАК'`);
        const after = await db.store.inTransaction((tx) => tx.readDictionaries());
        expect(after.nameByCode.programLevels['БАК']).toBe('Бакалавр X');
        await db.client.query(`UPDATE program_levels SET name = 'Бакалавриат' WHERE code = 'БАК'`);
    });

    it('держит shared lock загрузчика: эксклюзивный lock из другого соединения не берётся', async () => {
        const probe = await db.store.inTransaction(async () => {
            const result = await db.client.query<{ ok: boolean }>(
                `SELECT pg_try_advisory_lock(hashtext('catalog-load')) AS ok`,
            );
            return result.rows[0].ok;
        });
        expect(probe).toBe(false);
    });
});
