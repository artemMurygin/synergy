import { randomUUID } from 'node:crypto';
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

const VIEW_COLUMNS: Record<string, string[]> = {
    sm_days: [
        'date',
        'old_date',
        'pages_checked',
        'cards',
        'changed_pages',
        'pages_added',
        'pages_removed',
        'not_downloaded',
        'doubtful',
        'ignored_by_rules',
    ],
    sm_cards: [
        'date',
        'card_key',
        'title',
        'url',
        'section',
        'tag',
        'summary',
        'pages_count',
        'blocks_changed',
    ],
    sm_card_pages: ['date', 'card_key', 'path', 'url', 'title'],
    sm_blocks: ['date', 'card_key', 'block_key', 'kind', 'heading', 'before_text', 'after_text'],
    sm_pages_added: ['date', 'path', 'url', 'title', 'section'],
    sm_pages_removed: ['date', 'path', 'url', 'title', 'section', 'reason'],
    sm_unreliable: ['date', 'url', 'kind', 'reason'],
};

describe.skipIf(adminUrl === undefined)('063_site_monitor_analytics_views migration', () => {
    const dbName = `sm_views_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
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
             VALUES ($1, $2, $3, 1, 10, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0)`,
            [id, date, status],
        );
        return id;
    };

    const createCard = async (runId: string, key: string): Promise<string> => {
        const id = randomUUID();
        await query(
            `INSERT INTO site_monitor_cards
               (id, run_id, card_key, position, tag_rank, title, first_url, section, pages_count,
                tag, summary_source, changes_count, search_text)
             VALUES ($1, $2, $3, 0, 0, 'Карточка', 'https://x.ru/a', '/a', 1,
                     'изменён текст', 'none', 3, '')`,
            [id, runId, key],
        );
        await query(
            `INSERT INTO site_monitor_card_pages (card_id, position, url, path, title)
             VALUES ($1, 0, 'https://x.ru/a', '/a', 'A')`,
            [id],
        );
        return id;
    };

    const createBlock = async (
        cardId: string,
        key: string,
        kind: string,
        textDiff: unknown,
        textLines: unknown,
    ): Promise<void> => {
        await query(
            `INSERT INTO site_monitor_card_blocks
               (card_id, block_key, position, kind, heading, text_diff, text_lines)
             VALUES ($1, $2, 0, $3, 'Заголовок', $4::jsonb, $5::jsonb)`,
            [
                cardId,
                key,
                kind,
                textDiff === null ? null : JSON.stringify(textDiff),
                textLines === null ? null : JSON.stringify(textLines),
            ],
        );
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

        const published = await createRun('2026-11-26', 'published');
        const card = await createCard(published, 'k1');
        await createBlock(
            card,
            'b-changed',
            'changed',
            {
                removed_lines: ['старая цена', 'вторая'],
                added_lines: ['Стоимость обучения выросла'],
            },
            null,
        );
        await createBlock(card, 'b-added', 'added', null, ['новая строка 1', 'новая строка 2']);
        await createBlock(card, 'b-removed', 'removed', null, ['удалённая строка']);

        const draft = await createRun('2026-11-27', 'uploading');
        await createCard(draft, 'k-draft');
        const superseded = await createRun('2026-11-26', 'superseded');
        await createCard(superseded, 'k-old');
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('hides drafts and superseded runs', async () => {
        const days = await query(`SELECT date::text AS date FROM sm_days ORDER BY date`);
        expect(days.map((d) => d.date)).toEqual(['2026-11-26']);
        const cards = await query(`SELECT card_key FROM sm_cards`);
        expect(cards.map((c) => c.card_key)).toEqual(['k1']);
    });

    it.each(Object.entries(VIEW_COLUMNS))(
        'view %s exposes exactly the documented columns',
        async (view, columns) => {
            const rows = await query(
                `SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
                [view],
            );
            expect(rows.map((r) => r.column_name)).toEqual(columns);
        },
    );

    it('renames changes_count to blocks_changed and first_url to url', async () => {
        const rows = await query(`SELECT blocks_changed, url FROM sm_cards`);
        expect(rows).toEqual([{ blocks_changed: 3, url: 'https://x.ru/a' }]);
    });

    it('joins block lines of changed, added and removed kinds', async () => {
        const rows = await query(
            `SELECT block_key, before_text, after_text FROM sm_blocks ORDER BY block_key`,
        );
        expect(rows).toEqual([
            {
                block_key: 'b-added',
                before_text: null,
                after_text: 'новая строка 1\nновая строка 2',
            },
            {
                block_key: 'b-changed',
                before_text: 'старая цена\nвторая',
                after_text: 'Стоимость обучения выросла',
            },
            { block_key: 'b-removed', before_text: 'удалённая строка', after_text: null },
        ]);
    });

    it('finds a block by text search', async () => {
        const rows = await query(
            `SELECT block_key FROM sm_blocks WHERE after_text ILIKE '%стоимост%'`,
        );
        expect(rows.map((r) => r.block_key)).toEqual(['b-changed']);
    });
});
