import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { SlonikSiteMonitorReportQuery } from './slonik-site-monitor-report.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const RANK: Record<string, number> = {
    'новый контент': 0,
    'удалён контент': 0,
    'изменён текст': 0,
    'исправление ссылок': 1,
    техническое: 2,
};

interface CardSeed {
    key: string;
    position: number;
    tag?: string;
    title?: string;
    summary?: string | null;
    paths?: string[];
    searchText?: string;
}

describe.skipIf(adminUrl === undefined)('SlonikSiteMonitorReportQuery (period)', () => {
    const dbName = `sm_report_period_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: SlonikSiteMonitorReportQuery;

    async function addRun(
        date: string,
        status: 'published' | 'superseded' | 'uploading' = 'published',
    ): Promise<string> {
        const id = randomUUID();
        await client.query(
            `INSERT INTO site_monitor_runs
               (id, run_date, old_date, status, schema_version, pages_checked, added_count,
                removed_count, changed_pages_count, cards_count, not_downloaded_count,
                doubtful_count, shared_appeared, shared_disappeared, shared_pages_total,
                ignored_by_rules, published_at)
             VALUES ($1, $2, NULL, $3, 1, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
                     CASE WHEN $3 = 'uploading' THEN NULL ELSE now() END)`,
            [id, date, status],
        );
        return id;
    }

    async function addCard(runId: string, seed: CardSeed): Promise<void> {
        const id = randomUUID();
        const tag = seed.tag ?? 'изменён текст';
        const paths = seed.paths ?? ['/about/a'];
        const title = seed.title ?? `Карточка ${seed.key}`;
        await client.query(
            `INSERT INTO site_monitor_cards
               (id, run_id, card_key, position, tag_rank, title, first_url, section, pages_count,
                tag, summary, summary_source, changes_count, meta, outside, search_text)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'none',1,'[]',NULL,$12)`,
            [
                id,
                runId,
                seed.key,
                seed.position,
                RANK[tag],
                title,
                `https://s.ru${paths[0]}`,
                paths[0].split('/').slice(0, 3).join('/'),
                paths.length,
                tag,
                seed.summary ?? null,
                (seed.searchText ?? title).toLowerCase(),
            ],
        );
        for (const [index, path] of paths.entries()) {
            await client.query(
                `INSERT INTO site_monitor_card_pages (card_id, position, url, path, title)
                 VALUES ($1,$2,$3,$4,'T')`,
                [id, index, `https://s.ru${path}`, path],
            );
        }
    }

    async function addAdded(runId: string, path: string): Promise<void> {
        await client.query(
            `INSERT INTO site_monitor_pages_added (run_id, url, path, title, section, lastmod, preview)
             VALUES ($1,$2,$3,'T','/x','2026-11-26','p')`,
            [runId, `https://s.ru${path}`, path],
        );
    }

    async function addRemoved(runId: string, path: string, reason: string): Promise<void> {
        await client.query(
            `INSERT INTO site_monitor_pages_removed (run_id, url, path, title, section, reason)
             VALUES ($1,$2,$3,'T','/x',$4)`,
            [runId, `https://s.ru${path}`, path, reason],
        );
    }

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        const transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        query = new SlonikSiteMonitorReportQuery(transactions);
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM site_monitor_runs');
    });

    describe('searchChangesInPeriod', () => {
        const base = { from: '2026-11-20', to: '2026-11-26', filter: {}, cursor: null };

        beforeEach(async () => {
            const d24 = await addRun('2026-11-24');
            const d26 = await addRun('2026-11-26');
            const d10 = await addRun('2026-11-10');
            const draft = await addRun('2026-11-25', 'uploading');
            const old = await addRun('2026-11-22', 'superseded');
            await addCard(d26, { key: 'k26a', position: 2, paths: ['/about/a'] });
            await addCard(d26, {
                key: 'k26b',
                position: 1,
                tag: 'техническое',
                paths: ['/about-us/b'],
            });
            await addCard(d26, {
                key: 'k26c',
                position: 0,
                tag: 'новый контент',
                paths: ['/news/c'],
            });
            await addCard(d24, { key: 'k24a', position: 0, paths: ['/about/a', '/about/z'] });
            await addCard(d10, { key: 'k10', position: 0 });
            await addCard(draft, { key: 'kdraft', position: 0 });
            await addCard(old, { key: 'kold', position: 0 });
        });

        it('returns only published runs inside the period, newest day first then day order', async () => {
            const result = await query.searchChangesInPeriod({ ...base, limit: 50 });
            expect(result.items.map((i) => [i.date, i.id])).toEqual([
                ['2026-11-26', 'k26c'],
                ['2026-11-26', 'k26a'],
                ['2026-11-26', 'k26b'],
                ['2026-11-24', 'k24a'],
            ]);
            expect(result.items[0]).toMatchObject({
                title: 'Карточка k26c',
                tag: 'новый контент',
                pagesCount: 1,
            });
            expect(result.next).toBeNull();
        });

        it('includes both boundary dates', async () => {
            const result = await query.searchChangesInPeriod({
                ...base,
                from: '2026-11-24',
                to: '2026-11-24',
                limit: 50,
            });
            expect(result.items.map((i) => i.id)).toEqual(['k24a']);
        });

        it('applies the same filters as the day list', async () => {
            const byTag = await query.searchChangesInPeriod({
                ...base,
                filter: { tags: ['техническое'] },
                limit: 50,
            });
            expect(byTag.items.map((i) => i.id)).toEqual(['k26b']);

            const substantive = await query.searchChangesInPeriod({
                ...base,
                filter: { substantive: true },
                limit: 50,
            });
            expect(substantive.items.map((i) => i.id)).toEqual(['k26c', 'k26a', 'k24a']);

            const section = await query.searchChangesInPeriod({
                ...base,
                filter: { section: '/about' },
                limit: 50,
            });
            expect(section.items.map((i) => i.id)).toEqual(['k26a', 'k24a']);

            const text = await query.searchChangesInPeriod({
                ...base,
                filter: { q: 'КАРТОЧКА K26B' },
                limit: 50,
            });
            expect(text.items.map((i) => i.id)).toEqual(['k26b']);
        });

        it('pages through results with a keyset cursor', async () => {
            const first = await query.searchChangesInPeriod({ ...base, limit: 3 });
            expect(first.items.map((i) => i.id)).toEqual(['k26c', 'k26a', 'k26b']);
            expect(first.next).toEqual({
                date: '2026-11-26',
                tagRank: 2,
                position: 1,
                cardKey: 'k26b',
            });
            const second = await query.searchChangesInPeriod({
                ...base,
                limit: 3,
                cursor: first.next,
            });
            expect(second.items.map((i) => i.id)).toEqual(['k24a']);
            expect(second.next).toBeNull();
        });

        it('aggregates over all matching cards, not only the page', async () => {
            const result = await query.searchChangesInPeriod({ ...base, limit: 1 });
            expect(result.items).toHaveLength(1);
            expect(result.aggregates.byDate).toEqual([
                { date: '2026-11-26', cards: 3 },
                { date: '2026-11-24', cards: 1 },
            ]);
            expect(result.aggregates.byTag).toEqual([
                { tag: 'новый контент', cards: 1 },
                { tag: 'удалён контент', cards: 0 },
                { tag: 'изменён текст', cards: 2 },
                { tag: 'исправление ссылок', cards: 0 },
                { tag: 'техническое', cards: 1 },
            ]);
            expect(result.aggregates.bySection).toEqual(
                expect.arrayContaining([
                    { section: '/about/a', cards: 2 },
                    { section: '/about-us/b', cards: 1 },
                ]),
            );
        });

        it('returns empty results for a period without published days', async () => {
            const result = await query.searchChangesInPeriod({
                ...base,
                from: '2026-01-01',
                to: '2026-01-10',
                limit: 10,
            });
            expect(result.items).toEqual([]);
            expect(result.next).toBeNull();
            expect(result.aggregates.byDate).toEqual([]);
        });
    });

    describe('pageHistory', () => {
        it('returns changed, added and removed events by day descending', async () => {
            const d24 = await addRun('2026-11-24');
            const d25 = await addRun('2026-11-25');
            const d26 = await addRun('2026-11-26');
            const d10 = await addRun('2026-11-10');
            const draft = await addRun('2026-11-23', 'uploading');
            await addCard(d26, {
                key: 'c26',
                position: 0,
                tag: 'изменён текст',
                summary: 'Поменяли цену',
                paths: ['/about/a', '/about/b'],
            });
            await addCard(d24, {
                key: 'c24',
                position: 0,
                tag: 'техническое',
                paths: ['/about/a'],
            });
            await addCard(d24, { key: 'other', position: 1, paths: ['/about/other'] });
            await addCard(d10, { key: 'c10', position: 0, paths: ['/about/a'] });
            await addCard(draft, { key: 'cdraft', position: 0, paths: ['/about/a'] });
            await addRemoved(d25, '/about/a', 'http_404');
            await addAdded(d24, '/about/a');
            await addAdded(d24, '/about/other');

            const { items, total } = await query.pageHistory({
                path: '/about/a',
                from: '2026-11-20',
                to: '2026-11-26',
                limit: 50,
            });
            expect(total).toBe(4);
            expect(items).toEqual([
                {
                    date: '2026-11-26',
                    event: 'changed',
                    cardKey: 'c26',
                    tag: 'изменён текст',
                    summary: 'Поменяли цену',
                },
                { date: '2026-11-25', event: 'removed', reason: 'http_404' },
                {
                    date: '2026-11-24',
                    event: 'changed',
                    cardKey: 'c24',
                    tag: 'техническое',
                    summary: null,
                },
                { date: '2026-11-24', event: 'added' },
            ]);
        });

        it('ignores superseded runs and respects the limit', async () => {
            const old = await addRun('2026-11-22', 'superseded');
            const d25 = await addRun('2026-11-25');
            const d26 = await addRun('2026-11-26');
            await addCard(old, { key: 'o', position: 0, paths: ['/p'] });
            await addCard(d25, { key: 'a', position: 0, paths: ['/p'] });
            await addCard(d26, { key: 'b', position: 0, paths: ['/p'] });
            const { items, total } = await query.pageHistory({
                path: '/p',
                from: '2026-11-01',
                to: '2026-11-30',
                limit: 1,
            });
            expect(items.map((i) => i.cardKey)).toEqual(['b']);
            expect(total).toBe(2);
        });
    });
});
