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

describe.skipIf(adminUrl === undefined)('044_catalog_extensions migration', () => {
    const dbName = `catalog_ext_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const query = async (sql: string): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql)).rows;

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

    it('installs vector and pg_search extensions', async () => {
        const rows = await query(
            `SELECT extname FROM pg_extension WHERE extname IN ('vector', 'pg_search')`,
        );
        expect(rows.map((r) => r.extname).sort()).toEqual(['pg_search', 'vector']);
    });

    it('is idempotent: repeated migrate() keeps schema_migrations unchanged', async () => {
        const [before] = await query(`SELECT count(*)::int AS n FROM schema_migrations`);
        await migrate(dbUrl);
        const [after] = await query(`SELECT count(*)::int AS n FROM schema_migrations`);
        expect(after.n).toBe(before.n);
    });
});
