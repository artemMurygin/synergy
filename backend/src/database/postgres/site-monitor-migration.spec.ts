import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна чистая PostgreSQL с pgvector.
// Админский URL задаётся через PROGRAMS_ETL_TEST_ADMIN_URL. Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('057_site_monitor migration', () => {
    const dbName = `sm_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const query = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const createRun = async (date: string, status: string): Promise<string> => {
        const id = randomUUID();
        await query(
            `INSERT INTO site_monitor_runs
               (id, run_date, status, schema_version, pages_checked, added_count, removed_count,
                changed_pages_count, cards_count, not_downloaded_count, doubtful_count,
                shared_appeared, shared_disappeared, shared_pages_total, ignored_by_rules)
             VALUES ($1, $2, $3, 1, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
            [id, date, status],
        );
        return id;
    };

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

    it('rejects a second published run for the same date', async () => {
        await createRun('2026-11-26', 'published');
        await expect(createRun('2026-11-26', 'published')).rejects.toThrow(
            /site_monitor_runs_published_uq/,
        );
    });

    it('allows several non-published runs for one date', async () => {
        await createRun('2026-11-25', 'published');
        await createRun('2026-11-25', 'superseded');
        await createRun('2026-11-25', 'uploading');
        await expect(createRun('2026-11-25', 'uploading')).resolves.toBeTypeOf('string');
    });

    it('rejects an unknown run status', async () => {
        await expect(createRun('2026-11-20', 'bogus')).rejects.toThrow(/check/i);
    });

    it('cascades run deletion to cards, blocks and shots', async () => {
        const runId = await createRun('2026-11-10', 'uploading');
        const cardId = randomUUID();
        await query(
            `INSERT INTO site_monitor_cards
               (id, run_id, card_key, position, tag_rank, title, first_url, section, pages_count,
                tag, summary_source, changes_count, search_text)
             VALUES ($1, $2, 'k1', 0, 0, 'T', 'https://x/a', '/a', 1, 'новый контент', 'none', 1, 't')`,
            [cardId, runId],
        );
        await query(
            `INSERT INTO site_monitor_card_pages (card_id, position, url, path, title)
             VALUES ($1, 0, 'https://x/a', '/a', 'T')`,
            [cardId],
        );
        await query(
            `INSERT INTO site_monitor_card_blocks (card_id, block_key, position, kind)
             VALUES ($1, 'changed:0', 0, 'changed')`,
            [cardId],
        );
        await query(
            `INSERT INTO site_monitor_block_shots (card_id, block_key, side, expected)
             VALUES ($1, 'changed:0', 'old', true)`,
            [cardId],
        );

        await query(`DELETE FROM site_monitor_runs WHERE id = $1`, [runId]);

        const counts = await query(
            `SELECT (SELECT count(*) FROM site_monitor_cards WHERE id = $1)::int AS cards,
                    (SELECT count(*) FROM site_monitor_card_pages WHERE card_id = $1)::int AS pages,
                    (SELECT count(*) FROM site_monitor_card_blocks WHERE card_id = $1)::int AS blocks,
                    (SELECT count(*) FROM site_monitor_block_shots WHERE card_id = $1)::int AS shots`,
            [cardId],
        );
        expect(counts).toEqual([{ cards: 0, pages: 0, blocks: 0, shots: 0 }]);
    });

    it('grants site_monitor.read to admin without scope', async () => {
        const rows = await query(
            `SELECT p.scope FROM auth_role_permissions p
             JOIN auth_roles r ON r.id = p.role_id
             WHERE r.system_key = 'admin' AND p.permission = 'site_monitor.read'`,
        );
        expect(rows).toEqual([{ scope: null }]);
    });

    it('does not grant the permission to other system roles', async () => {
        const rows = await query(
            `SELECT 1 FROM auth_role_permissions p
             JOIN auth_roles r ON r.id = p.role_id
             WHERE r.system_key IN ('developer', 'employee') AND p.permission = 'site_monitor.read'`,
        );
        expect(rows).toHaveLength(0);
    });

    it('has path indexes with text_pattern_ops', async () => {
        const rows = await query(
            `SELECT indexname FROM pg_indexes WHERE indexname LIKE 'site\\_monitor\\_%\\_path%'`,
        );
        expect(rows.map((r) => r.indexname).sort()).toEqual([
            'site_monitor_card_pages_path_idx',
            'site_monitor_card_pages_path_prefix_idx',
            'site_monitor_pages_added_path_idx',
            'site_monitor_pages_removed_path_idx',
        ]);
    });

    it('058 adds the block title column and can be applied again safely', async () => {
        const columns = async (): Promise<Record<string, unknown>[]> =>
            query(
                `SELECT column_name FROM information_schema.columns
                 WHERE table_name = 'site_monitor_card_blocks' AND column_name = 'title'`,
            );
        expect(await columns()).toHaveLength(1);
        const sql = await readFile(
            join(
                __dirname,
                '..',
                '..',
                '..',
                'db',
                'migrations',
                '058_site_monitor_block_title.sql',
            ),
            'utf8',
        );
        await client.query(sql);
        expect(await columns()).toHaveLength(1);
    });
});
