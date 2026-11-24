import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('054_synergy_essay_checks migration', () => {
    const dbName = `essay_checks_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const query = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const insert = (
        id: string,
        status: string,
        source = 'text',
    ): Promise<Record<string, unknown>[]> =>
        query(
            `INSERT INTO synergy_essay_checks
                (id, status, topic, essay_text, source, word_count, expires_at)
             VALUES ($1, $2, 'Тема', 'Текст', $3, 1, now() + interval '30 days')`,
            [id, status, source],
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
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('creates the table with the expected columns', async () => {
        const columns = await query(
            `SELECT column_name, is_nullable FROM information_schema.columns
             WHERE table_name = 'synergy_essay_checks' ORDER BY column_name`,
        );
        const nullable: Record<string, unknown> = Object.fromEntries(
            columns.map((c): [string, unknown] => [String(c.column_name), c.is_nullable]),
        );
        expect(Object.keys(nullable).sort()).toEqual(
            [
                'completed_at',
                'created_at',
                'error_code',
                'essay_text',
                'expires_at',
                'id',
                'result',
                'source',
                'started_at',
                'status',
                'topic',
                'word_count',
            ].sort(),
        );
        expect(nullable.result).toBe('YES');
        expect(nullable.error_code).toBe('YES');
        expect(nullable.started_at).toBe('YES');
        expect(nullable.completed_at).toBe('YES');
        expect(nullable.essay_text).toBe('NO');
        expect(nullable.expires_at).toBe('NO');
    });

    it('accepts the four statuses and rejects others', async () => {
        for (const status of ['queued', 'processing', 'done', 'failed']) {
            await insert(randomUUID(), status);
        }
        await expect(insert(randomUUID(), 'unknown')).rejects.toThrow(/check/i);
    });

    it('rejects an unknown source', async () => {
        await expect(insert(randomUUID(), 'queued', 'rtf')).rejects.toThrow(/check/i);
    });

    it('creates indexes on (expires_at) and (status, created_at)', async () => {
        const rows = await query(
            `SELECT indexdef FROM pg_indexes WHERE tablename = 'synergy_essay_checks'`,
        );
        const defs = rows.map((r) => String(r.indexdef));
        expect(defs.some((d) => d.includes('(expires_at)'))).toBe(true);
        expect(defs.some((d) => d.includes('(status, created_at)'))).toBe(true);
    });
});
