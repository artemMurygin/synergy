import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CatalogEditorQuery } from '../../../infrastructure/persistence/catalog-editor-query';
import type {
    CatalogRecordListQuery,
    CatalogRecordPage,
} from '../../../domain/ports/catalog-editor-query.port';
import {
    createTestDatabase,
    hasTestDatabase,
    type TestDatabase,
} from '../../support/reference-test-database';
import {
    COURSES_TOTAL,
    EDITOR_LOGIN,
    PROGRAMS_TOTAL,
    PSYCHOLOGY_PROGRAMS,
    seedCatalog,
    type FixtureIds,
} from './catalog-query.fixtures';

// Интеграционный тест: нужна PostgreSQL (PROGRAMS_ETL_TEST_ADMIN_URL), иначе пропускается.
describe.skipIf(!hasTestDatabase)('CatalogEditorQuery.list (БД)', () => {
    let db: TestDatabase;
    let ids: FixtureIds;
    let query: CatalogEditorQuery;

    const programs = (extra: Partial<CatalogRecordListQuery> = {}): Promise<CatalogRecordPage> =>
        query.list({ kind: 'program', sort: 'source_id', page: 1, pageSize: 50, ...extra });
    const courses = (extra: Partial<CatalogRecordListQuery> = {}): Promise<CatalogRecordPage> =>
        query.list({ kind: 'course', sort: 'source_id', page: 1, pageSize: 50, ...extra });

    beforeAll(async () => {
        db = await createTestDatabase('ce_query_list');
        ids = await seedCatalog(db.client);
        await db.client.query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by)
             VALUES ('program', 'ПРГ-0003', 4, '2026-05-01T10:00:00Z', $1)`,
            [ids.editorId],
        );
        query = new CatalogEditorQuery(db.pool);
    }, 180_000);

    afterAll(async () => {
        await db.drop();
    });

    it('страница 12 из 581 по 50: 31 запись, total 581, порядок по source_id', async () => {
        const page = await programs({ page: 12 });
        expect(page.total).toBe(PROGRAMS_TOTAL);
        expect(page.page).toBe(12);
        expect(page.pageSize).toBe(50);
        expect(page.items).toHaveLength(31);
        expect(page.items[0]?.sourceId).toBe('ПРГ-0551');
        expect(page.items.at(-1)?.sourceId).toBe('ПРГ-0581');
    });

    it('страница за пределами списка: пустые items, total сохраняется', async () => {
        const page = await programs({ page: 99 });
        expect(page.items).toEqual([]);
        expect(page.total).toBe(PROGRAMS_TOTAL);
    });

    it('записи без source_id скрыты: у программ и у курсов', async () => {
        expect((await programs({ pageSize: 100, q: 'Скрытая' })).total).toBe(0);
        expect((await courses()).total).toBe(COURSES_TOTAL);
    });

    it('поиск «психолог» без учёта регистра: название, направление, профиль', async () => {
        const found = await programs({ q: 'психолог', pageSize: 100 });
        expect(found.total).toBe(PSYCHOLOGY_PROGRAMS);
        expect((await programs({ q: 'ПСИХОЛОГ', pageSize: 100 })).total).toBe(PSYCHOLOGY_PROGRAMS);
        const ids7 = (await programs({ q: 'консультирование' })).items.map((i) => i.sourceId);
        expect(ids7).toEqual(['ПРГ-0007']);
        const profile = (await programs({ q: 'клиническая' })).items.map((i) => i.sourceId);
        expect(profile).toEqual(['ПРГ-0003']);
    });

    it('поиск по source_id и экранирование подстановочных знаков', async () => {
        expect((await programs({ q: 'прг-0581' })).items.map((i) => i.sourceId)).toEqual([
            'ПРГ-0581',
        ]);
        expect((await programs({ q: '%' })).total).toBe(0);
        expect((await programs({ q: '_' })).total).toBe(0);
    });

    it('поиск по курсам: название, у курса нет профиля', async () => {
        const found = await courses({ q: 'психолог' });
        expect(found.items.map((i) => i.sourceId)).toEqual(['КРС-0004']);
        expect((await courses({ q: 'клиническая' })).total).toBe(0);
    });

    it('фильтр формы: программы и курсы с вариантом этой формы', async () => {
        const online = await programs({ studyFormat: 'pko_online', pageSize: 100 });
        expect(online.total).toBe(Math.floor(PROGRAMS_TOTAL / 5));
        expect((await programs({ studyFormat: 'pko' })).total).toBe(PROGRAMS_TOTAL);
        expect((await courses({ studyFormat: 'course_online' })).total).toBe(COURSES_TOTAL);
        expect((await courses({ studyFormat: 'course_offline' })).total).toBe(0);
    });

    it('фильтры уровня, вида курса и организации', async () => {
        expect((await programs({ level: 'БАК' })).total).toBe(291);
        expect((await programs({ level: 'МАГ' })).total).toBe(290);
        expect((await courses({ courseKind: 'ПК' })).total).toBe(10);
        expect((await programs({ organisation: ids.orgB })).total).toBe(194);
        expect((await courses({ organisation: ids.orgA })).total).toBe(10);
        expect(
            (await programs({ level: 'БАК', organisation: ids.orgB, q: 'программа' })).total,
        ).toBe(97);
    });

    it('строка списка: организация, уровень, число вариантов, мин и макс цена числом, версия 1 без отметки', async () => {
        const [row] = (await programs({ q: 'ПРГ-0005' })).items;
        expect(row).toMatchObject({
            sourceId: 'ПРГ-0005',
            title: 'Программа 5',
            organisation: null,
            levelOrKind: 'БАК',
            offersCount: 2,
            minPrice: 40000,
            maxPrice: 100005,
            updatedAt: null,
            updatedBy: null,
            version: 1,
        });
        const [one] = (await programs({ q: 'ПРГ-0001' })).items;
        expect(one).toMatchObject({ organisation: 'Вуз Б', offersCount: 1, minPrice: 100001 });
        const [course] = (await courses({ q: 'КРС-0002' })).items;
        expect(course).toMatchObject({
            title: 'Курс 2',
            organisation: 'Вуз А',
            levelOrKind: 'ПК',
            offersCount: 1,
            minPrice: 9990,
            maxPrice: 9990,
        });
    });

    it('подзаголовок строки: профиль программы, направление курса, пустое - null', async () => {
        await db.client.query(
            `INSERT INTO programs (source_id, specialization, profile) VALUES ('ПРГ-9998', 'С профилем', '  Клиника  '), ('ПРГ-9997', 'Пустой профиль', '   ')`,
        );
        await db.client.query(
            `INSERT INTO courses (source_id, name, direction) VALUES ('КРС-9998', 'С направлением', 'Строительство')`,
        );
        const [withProfile] = (await programs({ q: 'ПРГ-9998' })).items;
        const [blankProfile] = (await programs({ q: 'ПРГ-9997' })).items;
        const [course] = (await courses({ q: 'КРС-9998' })).items;
        expect(withProfile.subtitle).toBe('Клиника');
        expect(blankProfile.subtitle).toBeNull();
        expect(course.subtitle).toBe('Строительство');
        await db.client.query(`DELETE FROM programs WHERE source_id IN ('ПРГ-9998', 'ПРГ-9997')`);
        await db.client.query(`DELETE FROM courses WHERE source_id = 'КРС-9998'`);
    });

    it('запись без вариантов: число 0 и цены null', async () => {
        await db.client.query(
            `INSERT INTO programs (source_id, specialization) VALUES ('ПРГ-9999', 'Без вариантов')`,
        );
        const [row] = (await programs({ q: 'ПРГ-9999' })).items;
        expect(row).toMatchObject({ offersCount: 0, minPrice: null, maxPrice: null });
        await db.client.query(`DELETE FROM programs WHERE source_id = 'ПРГ-9999'`);
    });

    it('отметка: версия, время и логин автора последней правки', async () => {
        const [row] = (await programs({ q: 'ПРГ-0003' })).items;
        expect(row.version).toBe(4);
        expect(row.updatedBy).toBe(EDITOR_LOGIN);
        expect(row.updatedAt?.toISOString()).toBe('2026-05-01T10:00:00.000Z');
    });

    it('сортировки: по названию и по времени правки (правленые первыми)', async () => {
        const byTitle = await programs({ sort: 'title', pageSize: 100 });
        const titles = byTitle.items.map((i) => i.title);
        expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
        const byUpdate = await programs({ sort: 'updated_at' });
        expect(byUpdate.items[0]?.sourceId).toBe('ПРГ-0003');
    });
});
