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

describe.skipIf(adminUrl === undefined)('049_catalog_programs migration', () => {
    const dbName = `catalog_prog_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
        (await client.query(sql, params)).rows[0] as T;
    const id = async (sql: string, params: unknown[] = []): Promise<string> =>
        (await one<{ id: string }>(sql, params)).id;
    const dictId = async (table: string, code: string): Promise<number> =>
        (await one<{ id: number }>(`SELECT id FROM ${table} WHERE code = $1`, [code])).id;
    const newProgram = async (): Promise<string> =>
        id(`INSERT INTO programs (direction, profile) VALUES ('d', 'p') RETURNING id`);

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

    describe('organisation', () => {
        it('rejects duplicate name with 23505', async () => {
            await client.query(`INSERT INTO organisation (name) VALUES ('Вуз А')`);
            await expect(
                client.query(`INSERT INTO organisation (name) VALUES ('Вуз А')`),
            ).rejects.toMatchObject({
                code: '23505',
            });
        });

        it('rejects blank name with 23514', async () => {
            await expect(
                client.query(`INSERT INTO organisation (name) VALUES ('   ')`),
            ).rejects.toMatchObject({
                code: '23514',
            });
        });
    });

    describe('qualification_project', () => {
        it('rejects duplicate (faculty, name) with 23505', async () => {
            await client.query(
                `INSERT INTO qualification_project (faculty, name) VALUES ('Ф', 'Проект')`,
            );
            await expect(
                client.query(
                    `INSERT INTO qualification_project (faculty, name) VALUES ('Ф', 'Проект')`,
                ),
            ).rejects.toMatchObject({ code: '23505' });
        });

        it('rejects duplicate name when faculty IS NULL (NULLS NOT DISTINCT)', async () => {
            await client.query(
                `INSERT INTO qualification_project (name) VALUES ('Без факультета')`,
            );
            await expect(
                client.query(`INSERT INTO qualification_project (name) VALUES ('Без факультета')`),
            ).rejects.toMatchObject({ code: '23505' });
        });

        it('rejects negative price with 23514', async () => {
            await expect(
                client.query(`INSERT INTO qualification_project (name, price) VALUES ('Цена', -1)`),
            ).rejects.toMatchObject({ code: '23514' });
        });
    });

    describe('program_info', () => {
        it('stores a row with two sections', async () => {
            const rowId = await id(
                `INSERT INTO program_info (about, teachers) VALUES ('о', 'преподаватели') RETURNING id`,
            );
            const row = await one<{ about: string; teachers: string; goals: string | null }>(
                `SELECT about, teachers, goals FROM program_info WHERE id = $1`,
                [rowId],
            );
            expect(row).toEqual({ about: 'о', teachers: 'преподаватели', goals: null });
        });
    });

    describe('programs', () => {
        it('stores a program with direction and profile only; has_government_support defaults to false', async () => {
            const programId = await newProgram();
            const row = await one<{
                has_government_support: boolean;
                organization_id: string | null;
            }>(`SELECT has_government_support, organization_id FROM programs WHERE id = $1`, [
                programId,
            ]);
            expect(row.has_government_support).toBe(false);
            expect(row.organization_id).toBeNull();
        });

        it('rejects unknown program_level_id with 23503', async () => {
            await expect(
                client.query(
                    `INSERT INTO programs (direction, profile, program_level_id) VALUES ('d', 'p', 32000)`,
                ),
            ).rejects.toMatchObject({ code: '23503' });
        });

        it('nulls program_info_id when program_info is deleted', async () => {
            const infoId = await id(`INSERT INTO program_info (about) VALUES ('x') RETURNING id`);
            const programId = await id(
                `INSERT INTO programs (direction, profile, program_info_id) VALUES ('d', 'p', $1) RETURNING id`,
                [infoId],
            );
            await client.query(`DELETE FROM program_info WHERE id = $1`, [infoId]);
            const row = await one<{ program_info_id: string | null }>(
                `SELECT program_info_id FROM programs WHERE id = $1`,
                [programId],
            );
            expect(row.program_info_id).toBeNull();
        });

        it('nulls qualification_project_id when qualification_project is deleted', async () => {
            const qpId = await id(
                `INSERT INTO qualification_project (name) VALUES ('Удаляемый') RETURNING id`,
            );
            const programId = await id(
                `INSERT INTO programs (direction, profile, qualification_project_id) VALUES ('d', 'p', $1) RETURNING id`,
                [qpId],
            );
            await client.query(`DELETE FROM qualification_project WHERE id = $1`, [qpId]);
            const row = await one<{ qualification_project_id: string | null }>(
                `SELECT qualification_project_id FROM programs WHERE id = $1`,
                [programId],
            );
            expect(row.qualification_project_id).toBeNull();
        });

        it('rejects deleting an organisation that has a program with 23503', async () => {
            const orgId = await id(
                `INSERT INTO organisation (name) VALUES ('С программой') RETURNING id`,
            );
            await client.query(
                `INSERT INTO programs (direction, profile, organization_id) VALUES ('d', 'p', $1)`,
                [orgId],
            );
            await expect(
                client.query(`DELETE FROM organisation WHERE id = $1`, [orgId]),
            ).rejects.toMatchObject({
                code: '23503',
            });
        });

        it.each(['organization_id', 'program_level_id', 'qualification_project_id'])(
            'has an index covering programs(%s)',
            async (column) => {
                const { rows } = await client.query<{ indexdef: string }>(
                    `SELECT indexdef FROM pg_indexes WHERE tablename = 'programs'`,
                );
                expect(rows.some((r) => r.indexdef.includes(`(${column})`))).toBe(true);
            },
        );
    });

    describe('program_offers and offer_prices', () => {
        it('rejects duplicate (program, pko, grade11) with 23505', async () => {
            const programId = await newProgram();
            const pko = await dictId('study_formats', 'pko');
            const base = await dictId('admission_bases', 'grade11');
            const sql = `INSERT INTO program_offers (program_id, study_format_id, admission_base_id) VALUES ($1, $2, $3)`;
            await client.query(sql, [programId, pko, base]);
            await expect(client.query(sql, [programId, pko, base])).rejects.toMatchObject({
                code: '23505',
            });
        });

        it('rejects duplicate (program, tf, NULL base) with 23505', async () => {
            const programId = await newProgram();
            const tf = await dictId('study_formats', 'tf');
            const sql = `INSERT INTO program_offers (program_id, study_format_id, admission_base_id) VALUES ($1, $2, NULL)`;
            await client.query(sql, [programId, tf]);
            await expect(client.query(sql, [programId, tf])).rejects.toMatchObject({
                code: '23505',
            });
        });

        it('rejects NULL study_format_id with 23502', async () => {
            const programId = await newProgram();
            await expect(
                client.query(
                    `INSERT INTO program_offers (program_id, study_format_id) VALUES ($1, NULL)`,
                    [programId],
                ),
            ).rejects.toMatchObject({ code: '23502' });
        });

        it('rejects invalid period and kind with 23514, and duplicate price with 23505', async () => {
            const programId = await newProgram();
            const pko = await dictId('study_formats', 'pko');
            const offerId = await id(
                `INSERT INTO program_offers (program_id, study_format_id) VALUES ($1, $2) RETURNING id`,
                [programId, pko],
            );
            const sql = `INSERT INTO offer_prices (offer_id, period, kind, amount) VALUES ($1, $2, $3, 100)`;
            await expect(
                client.query(sql, [offerId, 'third_year', 'standard']),
            ).rejects.toMatchObject({ code: '23514' });
            await expect(client.query(sql, [offerId, 'first_year', 'vip'])).rejects.toMatchObject({
                code: '23514',
            });
            await client.query(sql, [offerId, 'first_year', 'standard']);
            await expect(
                client.query(sql, [offerId, 'first_year', 'standard']),
            ).rejects.toMatchObject({ code: '23505' });
        });

        it('cascades program deletion to offers and prices', async () => {
            const programId = await newProgram();
            const pko = await dictId('study_formats', 'pko');
            const offerId = await id(
                `INSERT INTO program_offers (program_id, study_format_id) VALUES ($1, $2) RETURNING id`,
                [programId, pko],
            );
            await client.query(
                `INSERT INTO offer_prices (offer_id, period, kind, amount) VALUES ($1, 'next_years', 'job_guarantee', 5)`,
                [offerId],
            );
            await client.query(`DELETE FROM programs WHERE id = $1`, [programId]);
            const offers = await client.query(`SELECT 1 FROM program_offers WHERE id = $1`, [
                offerId,
            ]);
            const prices = await client.query(`SELECT 1 FROM offer_prices WHERE offer_id = $1`, [
                offerId,
            ]);
            expect(offers.rowCount).toBe(0);
            expect(prices.rowCount).toBe(0);
        });

        it('rejects deleting a study_format referenced by an offer with 23503', async () => {
            const programId = await newProgram();
            const formatId = await dictId('study_formats', 'pzo');
            await client.query(
                `INSERT INTO program_offers (program_id, study_format_id) VALUES ($1, $2)`,
                [programId, formatId],
            );
            await expect(
                client.query(`DELETE FROM study_formats WHERE id = $1`, [formatId]),
            ).rejects.toMatchObject({
                code: '23503',
            });
        });
    });
});
