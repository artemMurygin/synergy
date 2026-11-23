import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL с vector и pg_search. Админский URL — PROGRAMS_ETL_TEST_ADMIN_URL.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('052_catalog_exams_source_ids migration', () => {
    const dbName = `catalog_ex_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const id = async (sql: string, params: unknown[] = []): Promise<string> => {
        const res = await client.query<{ id: string }>(sql, params);
        return res.rows[0].id;
    };
    const newProgram = (sourceId: string | null = null): Promise<string> =>
        id(
            `INSERT INTO programs (direction, profile, source_id) VALUES ('d', 'p', $1) RETURNING id`,
            [sourceId],
        );
    const baseId = (code: string): Promise<string> =>
        id(`SELECT id FROM admission_bases WHERE code = $1`, [code]);
    const newExam = (
        programId: string,
        base: string | null,
        kind: string,
        text = 'Русский язык',
    ): Promise<unknown> =>
        client.query(
            `INSERT INTO program_exams (program_id, admission_base_id, kind, text) VALUES ($1, $2, $3, $4)`,
            [programId, base, kind, text],
        );

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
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

    describe('program_exams', () => {
        it('rejects a repeated (program, base, kind) with 23505', async () => {
            const p = await newProgram();
            const b = await baseId('grade11');
            await newExam(p, b, 'required');
            await expect(newExam(p, b, 'required')).rejects.toMatchObject({ code: '23505' });
        });

        it('allows the same base with a different kind', async () => {
            const p = await newProgram();
            const b = await baseId('grade11');
            await newExam(p, b, 'required');
            await newExam(p, b, 'choice');
        });

        it('rejects an unknown kind with 23514', async () => {
            const p = await newProgram();
            await expect(newExam(p, null, 'optional')).rejects.toMatchObject({ code: '23514' });
        });

        it('rejects blank text with 23514', async () => {
            const p = await newProgram();
            await expect(newExam(p, null, 'all', '   ')).rejects.toMatchObject({ code: '23514' });
        });

        it('accepts exams without a base and rejects a repeat of them', async () => {
            const p = await newProgram();
            await newExam(p, null, 'all');
            await newExam(p, null, 'audition');
            await expect(newExam(p, null, 'all')).rejects.toMatchObject({ code: '23505' });
        });

        it('rejects an unknown admission base with 23503', async () => {
            const p = await newProgram();
            await expect(newExam(p, '32000', 'all')).rejects.toMatchObject({ code: '23503' });
        });

        it('cascades deletion from the program', async () => {
            const p = await newProgram();
            await newExam(p, await baseId('vo'), 'all');
            await newExam(p, null, 'audition');
            await client.query(`DELETE FROM programs WHERE id = $1`, [p]);
            const res = await client.query(`SELECT 1 FROM program_exams WHERE program_id = $1`, [
                p,
            ]);
            expect(res.rowCount).toBe(0);
        });

        it('has an index on program_id', async () => {
            const res = await client.query(
                `SELECT 1 FROM pg_indexes WHERE tablename = 'program_exams' AND indexdef ILIKE '%(program_id)%'`,
            );
            expect(res.rowCount).toBeGreaterThan(0);
        });
    });

    describe('source_id', () => {
        it('rejects a repeated programs.source_id with 23505', async () => {
            await newProgram('ПРГ-0001');
            await expect(newProgram('ПРГ-0001')).rejects.toMatchObject({ code: '23505' });
        });

        it('allows several programs without source_id', async () => {
            await newProgram(null);
            await newProgram(null);
        });

        it('rejects a repeated courses.source_id with 23505', async () => {
            await client.query(`INSERT INTO courses (name, source_id) VALUES ('К1', 'КРС-0001')`);
            await expect(
                client.query(`INSERT INTO courses (name, source_id) VALUES ('К2', 'КРС-0001')`),
            ).rejects.toMatchObject({ code: '23505' });
        });

        it('allows several courses without source_id', async () => {
            await client.query(`INSERT INTO courses (name) VALUES ('Б1')`);
            await client.query(`INSERT INTO courses (name) VALUES ('Б2')`);
        });
    });
});
