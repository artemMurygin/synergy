import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CatalogEditorQuery } from '../../../infrastructure/persistence/catalog-editor-query';
import {
    createTestDatabase,
    hasTestDatabase,
    type TestDatabase,
} from '../../support/reference-test-database';
import {
    COURSES_TOTAL,
    EDITOR_LOGIN,
    PROGRAMS_TOTAL,
    seedCatalog,
    type FixtureIds,
} from './catalog-query.fixtures';

// Интеграционный тест: нужна PostgreSQL (PROGRAMS_ETL_TEST_ADMIN_URL), иначе пропускается.
describe.skipIf(!hasTestDatabase)('CatalogEditorQuery: сущности-справочники и ссылки (БД)', () => {
    let db: TestDatabase;
    let ids: FixtureIds;
    let query: CatalogEditorQuery;

    const dictionaryId = async (table: string, code: string): Promise<string> =>
        String(
            (
                await db.client.query<{ id: number }>(`SELECT id FROM ${table} WHERE code = $1`, [
                    code,
                ])
            ).rows[0].id,
        );

    beforeAll(async () => {
        db = await createTestDatabase('ce_query_ref');
        ids = await seedCatalog(db.client);
        query = new CatalogEditorQuery(db.pool);
    }, 180_000);

    afterAll(async () => {
        await db.drop();
    });

    it('organisations(): число программ и курсов, версия 1 без отметки; скрытые записи считаются', async () => {
        const rows = await query.organisations();
        expect(rows.map((r) => r.name)).toEqual(['Вуз А', 'Вуз Б', 'Вуз без каталога']);
        const byId = new Map(rows.map((r) => [r.id, r]));
        expect(byId.get(ids.orgA)).toMatchObject({ programsCount: 194, coursesCount: 10 });
        expect(byId.get(ids.orgB)).toMatchObject({ programsCount: 194, coursesCount: 10 });
        expect(byId.get(ids.orgUnused)).toMatchObject({ programsCount: 0, coursesCount: 0 });
        expect(byId.get(ids.orgA)?.mark.version.value).toBe(1);
        expect(byId.get(ids.orgA)?.mark.updatedAt).toBeNull();
    });

    it('organisations(): отметка с автором', async () => {
        await db.client.query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by)
             VALUES ('organisation', $1, 3, now(), $2)`,
            [ids.orgUnused, ids.editorId],
        );
        const row = (await query.organisations()).find((r) => r.id === ids.orgUnused);
        expect(row?.mark.version.value).toBe(3);
        expect(row?.updatedByLogin).toBe(EDITOR_LOGIN);
    });

    it('qualificationProjects(): число программ, цена числом, отметка', async () => {
        const rows = await query.qualificationProjects();
        const used = rows.find((r) => r.id === ids.projectUsed);
        expect(used).toMatchObject({
            faculty: 'Фак',
            name: 'Проект 1',
            price: 1500.5,
            programsCount: 1,
        });
        expect(used?.mark.version.value).toBe(1);
        const unused = rows.find((r) => r.id === ids.projectUnused);
        expect(unused).toMatchObject({ faculty: null, price: null, programsCount: 0 });
    });

    it('dictionaries(): четыре справочника в порядке sortOrder с usageCount, группами и версией', async () => {
        const formatId = await dictionaryId('study_formats', 'pko_online');
        await db.client.query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at)
             VALUES ('study_format', $1, 5, now())`,
            [formatId],
        );
        const all = await query.dictionaries();
        expect(all.program_level.map((e) => e.code).slice(0, 3)).toEqual(['АСП', 'БАК', 'МАГ']);
        expect(all.program_level.find((e) => e.code === 'БАК')).toMatchObject({
            usageCount: 291,
            sortOrder: 2,
            name: 'Бакалавриат',
        });
        expect(all.course_kind.find((e) => e.code === 'ПК')?.usageCount).toBe(COURSES_TOTAL / 2);
        expect(all.admission_base.find((e) => e.code === 'grade11')?.usageCount).toBe(
            PROGRAMS_TOTAL,
        );
        expect(all.admission_base.find((e) => e.code === 'vo')?.usageCount).toBe(1);
        const formats = all.study_format;
        expect(formats.map((f) => f.sortOrder)).toEqual(
            [...formats.map((f) => f.sortOrder)].sort((a, b) => a - b),
        );
        expect(formats.find((f) => f.code === 'pko')).toMatchObject({
            usageCount: PROGRAMS_TOTAL,
            groups: ['offline'],
        });
        expect(formats.find((f) => f.code === 'course_online')?.usageCount).toBe(COURSES_TOTAL);
        const online = formats.find((f) => f.code === 'pko_online');
        expect(online?.usageCount).toBe(116);
        expect(online?.mark.version.value).toBe(5);
        expect(all.program_level[0]?.groups).toBeUndefined();
    });

    it('dictionaries(): usageCount считает ссылки (варианты, испытания), а не записи', async () => {
        await db.client.query(
            `INSERT INTO program_offers (program_id, study_format_id, admission_base_id)
             SELECT p.id, (SELECT id FROM study_formats WHERE code = 'pko_online'),
                    (SELECT id FROM admission_bases WHERE code = 'grade11')
             FROM programs p WHERE p.source_id = 'ПРГ-0001'`,
        );
        await db.client.query(
            `INSERT INTO program_exams (program_id, admission_base_id, kind, text)
             SELECT p.id, (SELECT id FROM admission_bases WHERE code = 'grade11'), 'required', 'Математика'
             FROM programs p WHERE p.source_id = 'ПРГ-0001'`,
        );
        try {
            const all = await query.dictionaries();
            // Основа: вариант pko, вариант pko_online и испытание в одной программе - три ссылки.
            expect(all.admission_base.find((e) => e.code === 'grade11')?.usageCount).toBe(
                PROGRAMS_TOTAL + 2,
            );
            // Форма pko_online: у ПРГ-0001 появился второй вариант, программ по-прежнему 116, ссылок 117.
            expect(all.study_format.find((f) => f.code === 'pko_online')?.usageCount).toBe(117);
        } finally {
            await db.client.query(`DELETE FROM program_exams WHERE text = 'Математика'`);
            await db.client.query(
                `DELETE FROM program_offers WHERE admission_base_id IS NOT NULL
                   AND study_format_id = (SELECT id FROM study_formats WHERE code = 'pko_online')`,
            );
        }
    });

    it('impact(): уровень, вид курса, форма, основа и организация', async () => {
        expect(
            await query.impact('program_level', await dictionaryId('program_levels', 'БАК')),
        ).toEqual({
            programs: 291,
            courses: 0,
        });
        expect(await query.impact('course_kind', await dictionaryId('course_kinds', 'ПП'))).toEqual(
            {
                programs: 0,
                courses: 10,
            },
        );
        expect(
            await query.impact('study_format', await dictionaryId('study_formats', 'pko')),
        ).toEqual({
            programs: PROGRAMS_TOTAL,
            courses: 0,
        });
        expect(
            await query.impact(
                'study_format',
                await dictionaryId('study_formats', 'course_online'),
            ),
        ).toEqual({ programs: 0, courses: COURSES_TOTAL });
        // Основа учитывает и варианты, и испытания: «vo» есть только в испытании ПРГ-0002.
        expect(
            await query.impact('admission_base', await dictionaryId('admission_bases', 'vo')),
        ).toEqual({
            programs: 1,
            courses: 0,
        });
        expect(await query.impact('organisation', ids.orgA)).toEqual({
            programs: 194,
            courses: 10,
        });
        expect(await query.impact('organisation', ids.orgUnused)).toEqual({
            programs: 0,
            courses: 0,
        });
    });

    it('impact(): несуществующий и некорректный идентификатор дают нули', async () => {
        expect(await query.impact('program_level', '99999')).toEqual({ programs: 0, courses: 0 });
        expect(await query.impact('program_level', 'abc')).toEqual({ programs: 0, courses: 0 });
        expect(await query.impact('organisation', 'не-uuid')).toEqual({ programs: 0, courses: 0 });
    });

    it('sourceIdsUsing(): source_id записей сущности по возрастанию, без записей без source_id', async () => {
        expect(
            await query.sourceIdsUsing(
                'admission_base',
                await dictionaryId('admission_bases', 'vo'),
            ),
        ).toEqual(['ПРГ-0002']);
        const forOrg = await query.sourceIdsUsing('organisation', ids.orgA);
        // 193 программы с source_id (скрытая программа исключена) и 10 курсов.
        expect(forOrg).toHaveLength(203);
        expect(forOrg).toEqual([...forOrg].sort());
        expect(forOrg.filter((s) => s.startsWith('КРС-'))).toHaveLength(10);
        expect(
            await query.sourceIdsUsing(
                'program_level',
                await dictionaryId('program_levels', 'АСП'),
            ),
        ).toEqual([]);
        const kind = await query.sourceIdsUsing(
            'course_kind',
            await dictionaryId('course_kinds', 'ПК'),
        );
        expect(kind).toHaveLength(10);
        // Форма с вариантами и программ, и курсов: запись не дублируется.
        await db.client.query(
            `INSERT INTO course_offers (course_id, tariff, study_format_id)
             SELECT c.id, 'basic', (SELECT id FROM study_formats WHERE code = 'pko')
             FROM courses c WHERE c.source_id = 'КРС-0001'`,
        );
        const pko = await query.sourceIdsUsing(
            'study_format',
            await dictionaryId('study_formats', 'pko'),
        );
        expect(pko).toHaveLength(PROGRAMS_TOTAL + 1);
        expect(new Set(pko).size).toBe(pko.length);
        expect(
            await query.impact('study_format', await dictionaryId('study_formats', 'pko')),
        ).toEqual({
            programs: PROGRAMS_TOTAL,
            courses: 1,
        });
    });
});
