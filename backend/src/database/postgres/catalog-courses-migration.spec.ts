import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL с установленными vector и pg_search. Админский URL задаётся через
// PROGRAMS_ETL_TEST_ADMIN_URL. Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('047_catalog_courses migration', () => {
    const dbName = `catalog_crs_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
        (await client.query(sql, params)).rows[0] as T;
    const id = async (sql: string, params: unknown[] = []): Promise<string> =>
        (await one<{ id: string }>(sql, params)).id;
    const dictId = async (table: string, code: string): Promise<number> =>
        (await one<{ id: number }>(`SELECT id FROM ${table} WHERE code = $1`, [code])).id;
    const newCourse = async (name = 'Курс'): Promise<string> =>
        id(`INSERT INTO courses (name) VALUES ($1) RETURNING id`, [name]);
    const newOffer = async (
        courseId: string,
        tariff = 'default',
        formatId: number | null = null,
    ): Promise<string> =>
        id(
            `INSERT INTO course_offers (course_id, tariff, study_format_id) VALUES ($1, $2, $3) RETURNING id`,
            [courseId, tariff, formatId],
        );

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
    }, 120_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    describe('courses', () => {
        it('saves a course with only name, organization_id and course_kind_id are NULL', async () => {
            const courseId = await newCourse('Только имя');
            const row = await one<{
                organization_id: string | null;
                course_kind_id: number | null;
            }>(`SELECT organization_id, course_kind_id FROM courses WHERE id = $1`, [courseId]);
            expect(row.organization_id).toBeNull();
            expect(row.course_kind_id).toBeNull();
        });

        it('rejects blank name with 23514', async () => {
            await expect(
                client.query(`INSERT INTO courses (name) VALUES ('   ')`),
            ).rejects.toMatchObject({
                code: '23514',
            });
        });

        it('allows duplicate names', async () => {
            await newCourse('Дубль');
            await expect(newCourse('Дубль')).resolves.toBeTypeOf('string');
        });

        it('sets course_info_id to NULL when course_info is deleted', async () => {
            const infoId = await id(
                `INSERT INTO course_info (about) VALUES ('о курсе') RETURNING id`,
            );
            const courseId = await id(
                `INSERT INTO courses (name, course_info_id) VALUES ('С описанием', $1) RETURNING id`,
                [infoId],
            );
            await client.query(`DELETE FROM course_info WHERE id = $1`, [infoId]);
            const row = await one<{ course_info_id: string | null }>(
                `SELECT course_info_id FROM courses WHERE id = $1`,
                [courseId],
            );
            expect(row.course_info_id).toBeNull();
        });

        it('rejects deleting an organisation that has a course with 23503', async () => {
            const orgId = await id(
                `INSERT INTO organisation (name) VALUES ('Вуз курса') RETURNING id`,
            );
            await client.query(
                `INSERT INTO courses (name, organization_id) VALUES ('Курс вуза', $1)`,
                [orgId],
            );
            await expect(
                client.query(`DELETE FROM organisation WHERE id = $1`, [orgId]),
            ).rejects.toMatchObject({
                code: '23503',
            });
        });

        it('has an index on courses (organization_id)', async () => {
            const row = await one<{ n: string }>(
                `SELECT count(*)::text AS n FROM pg_indexes
                 WHERE tablename = 'courses' AND indexdef ILIKE '%(organization_id)%'`,
            );
            expect(Number(row.n)).toBeGreaterThanOrEqual(1);
        });
    });

    describe('course_offers', () => {
        it('rejects tariff vip with 23514', async () => {
            const courseId = await newCourse();
            await expect(newOffer(courseId, 'vip')).rejects.toMatchObject({ code: '23514' });
        });

        it('rejects hours = 0 with 23514', async () => {
            const courseId = await newCourse();
            await expect(
                client.query(
                    `INSERT INTO course_offers (course_id, tariff, hours) VALUES ($1, 'default', 0)`,
                    [courseId],
                ),
            ).rejects.toMatchObject({ code: '23514' });
        });

        it('rejects duplicate (course, default, NULL format) with 23505', async () => {
            const courseId = await newCourse();
            await newOffer(courseId, 'default', null);
            await expect(newOffer(courseId, 'default', null)).rejects.toMatchObject({
                code: '23505',
            });
        });

        it('references the course_online format from the shared study_formats', async () => {
            const courseId = await newCourse();
            const formatId = await dictId('study_formats', 'course_online');
            const offerId = await newOffer(courseId, 'basic', formatId);
            const row = await one<{ code: string }>(
                `SELECT sf.code FROM course_offers o JOIN study_formats sf ON sf.id = o.study_format_id WHERE o.id = $1`,
                [offerId],
            );
            expect(row.code).toBe('course_online');
        });
    });

    describe('course_prices', () => {
        it('rejects duplicate (offer, full) with 23505', async () => {
            const offerId = await newOffer(await newCourse());
            await client.query(
                `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'full', 100)`,
                [offerId],
            );
            await expect(
                client.query(
                    `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'full', 200)`,
                    [offerId],
                ),
            ).rejects.toMatchObject({ code: '23505' });
        });

        it('rejects kind student with 23514', async () => {
            const offerId = await newOffer(await newCourse());
            await expect(
                client.query(
                    `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'student', 1)`,
                    [offerId],
                ),
            ).rejects.toMatchObject({ code: '23514' });
        });

        it('rejects amount = -1 with 23514', async () => {
            const offerId = await newOffer(await newCourse());
            await expect(
                client.query(
                    `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'full', -1)`,
                    [offerId],
                ),
            ).rejects.toMatchObject({ code: '23514' });
        });
    });

    describe('cascade', () => {
        it('deleting a course deletes its offers and prices', async () => {
            const courseId = await newCourse();
            const offerId = await newOffer(courseId);
            await client.query(
                `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'full', 100)`,
                [offerId],
            );
            await client.query(`DELETE FROM courses WHERE id = $1`, [courseId]);
            const offers = await one<{ n: string }>(
                `SELECT count(*)::text AS n FROM course_offers WHERE course_id = $1`,
                [courseId],
            );
            const prices = await one<{ n: string }>(
                `SELECT count(*)::text AS n FROM course_prices WHERE course_offer_id = $1`,
                [offerId],
            );
            expect(offers.n).toBe('0');
            expect(prices.n).toBe('0');
        });
    });
});
