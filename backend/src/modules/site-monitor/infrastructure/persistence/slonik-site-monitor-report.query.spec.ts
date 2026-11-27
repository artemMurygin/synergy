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

function must<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) throw new Error('Expected a value');
    return value;
}

interface RunSeed {
    date: string;
    oldDate?: string | null;
    status?: 'uploading' | 'published' | 'superseded';
    added?: number;
    removed?: number;
    changedPages?: number;
    cards?: number;
    notDownloaded?: number;
    doubtful?: number;
}

interface BlockSeed {
    key: string;
    kind?: 'changed' | 'added' | 'removed';
    heading?: string | null;
    label?: string | null;
    textDiff?: unknown;
    lines?: number | null;
    preview?: string | null;
    textLines?: unknown;
    links?: unknown;
    images?: unknown;
    shots?: { side: 'old' | 'new'; objectKey?: string | null; unavailable?: string | null }[];
}

interface CardSeed {
    key: string;
    position: number;
    tag?: string;
    tagRank?: number;
    title?: string;
    section?: string;
    summary?: string | null;
    summarySource?: 'model' | 'template' | 'none';
    changesCount?: number;
    pages?: { url: string; title?: string }[];
    meta?: unknown;
    outside?: unknown;
    searchText?: string;
    blocks?: BlockSeed[];
}

const RANK: Record<string, number> = {
    'новый контент': 0,
    'удалён контент': 0,
    'изменён текст': 0,
    'исправление ссылок': 1,
    техническое: 2,
};

describe.skipIf(adminUrl === undefined)('SlonikSiteMonitorReportQuery', () => {
    const dbName = `sm_report_query_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: SlonikSiteMonitorReportQuery;

    async function addRun(seed: RunSeed): Promise<string> {
        const id = randomUUID();
        const status = seed.status ?? 'published';
        await client.query(
            `INSERT INTO site_monitor_runs
               (id, run_date, old_date, status, schema_version, pages_checked, added_count,
                removed_count, changed_pages_count, cards_count, not_downloaded_count,
                doubtful_count, shared_appeared, shared_disappeared, shared_pages_total,
                ignored_by_rules, published_at)
             VALUES ($1, $2, $3, $4, 1, 100, $5, $6, $7, $8, $9, $10, 3, 2, 7, 4,
                     CASE WHEN $4 = 'uploading' THEN NULL ELSE now() END)`,
            [
                id,
                seed.date,
                seed.oldDate ?? null,
                status,
                seed.added ?? 0,
                seed.removed ?? 0,
                seed.changedPages ?? 0,
                seed.cards ?? 0,
                seed.notDownloaded ?? 0,
                seed.doubtful ?? 0,
            ],
        );
        return id;
    }

    async function addCard(runId: string, seed: CardSeed): Promise<string> {
        const id = randomUUID();
        const tag = seed.tag ?? 'изменён текст';
        const pages = seed.pages ?? [{ url: 'https://s.ru/about/a', title: 'A' }];
        const title = seed.title ?? `Карточка ${seed.key}`;
        await client.query(
            `INSERT INTO site_monitor_cards
               (id, run_id, card_key, position, tag_rank, title, first_url, section, pages_count,
                tag, summary, summary_source, changes_count, meta, outside, search_text)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
                id,
                runId,
                seed.key,
                seed.position,
                seed.tagRank ?? RANK[tag],
                title,
                pages[0].url,
                seed.section ?? '/about/a',
                pages.length,
                tag,
                seed.summary ?? null,
                seed.summarySource ?? 'none',
                seed.changesCount ?? 1,
                JSON.stringify(seed.meta ?? []),
                seed.outside === undefined ? null : JSON.stringify(seed.outside),
                (seed.searchText ?? title).toLowerCase(),
            ],
        );
        for (const [index, page] of pages.entries()) {
            const path = new URL(page.url).pathname;
            await client.query(
                `INSERT INTO site_monitor_card_pages (card_id, position, url, path, title)
                 VALUES ($1,$2,$3,$4,$5)`,
                [id, index, page.url, path, page.title ?? ''],
            );
        }
        for (const [index, block] of (seed.blocks ?? []).entries()) {
            const json = (value: unknown): string | null =>
                value === undefined || value === null ? null : JSON.stringify(value);
            await client.query(
                `INSERT INTO site_monitor_card_blocks
                   (card_id, block_key, position, kind, heading, label, text_diff, lines, preview,
                    text_lines, links, images)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                [
                    id,
                    block.key,
                    index,
                    block.kind ?? block.key.split(':')[0],
                    block.heading ?? null,
                    block.label ?? null,
                    json(block.textDiff),
                    block.lines ?? null,
                    block.preview ?? null,
                    json(block.textLines),
                    json(block.links),
                    json(block.images),
                ],
            );
            for (const shot of block.shots ?? []) {
                await client.query(
                    `INSERT INTO site_monitor_block_shots
                       (card_id, block_key, side, expected, object_key, size_bytes, unavailable)
                     VALUES ($1,$2,$3,true,$4,$5,$6)`,
                    [
                        id,
                        block.key,
                        shot.side,
                        shot.objectKey ?? null,
                        shot.objectKey === undefined || shot.objectKey === null ? null : 10,
                        shot.unavailable ?? null,
                    ],
                );
            }
        }
        return id;
    }

    async function addAdded(
        runId: string,
        url: string,
        section: string,
        title: string | null = 'T',
    ): Promise<void> {
        await client.query(
            `INSERT INTO site_monitor_pages_added (run_id, url, path, title, section, lastmod, preview)
             VALUES ($1,$2,$3,$4,$5,'2026-11-26','prev')`,
            [runId, url, new URL(url).pathname, title, section],
        );
    }

    async function addRemoved(
        runId: string,
        url: string,
        section: string,
        reason: string,
        title: string | null = 'T',
    ): Promise<void> {
        await client.query(
            `INSERT INTO site_monitor_pages_removed (run_id, url, path, title, section, reason)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [runId, url, new URL(url).pathname, title, section, reason],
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

    describe('listRuns', () => {
        beforeEach(async () => {
            for (const date of ['2026-11-20', '2026-11-21', '2026-11-24', '2026-11-26']) {
                await addRun({
                    date,
                    oldDate: '2026-11-19',
                    added: 1,
                    removed: 2,
                    changedPages: 3,
                    cards: 4,
                    notDownloaded: 5,
                    doubtful: 6,
                });
            }
            await addRun({ date: '2026-11-27', status: 'uploading' });
            await addRun({ date: '2026-11-22', status: 'superseded' });
        });

        it('lists published days newest first, hiding drafts and superseded runs', async () => {
            const result = await query.listRuns({ limit: 30, before: null });
            expect(result.items.map((i) => i.date)).toEqual([
                '2026-11-26',
                '2026-11-24',
                '2026-11-21',
                '2026-11-20',
            ]);
            expect(result.nextBefore).toBeNull();
            expect(result.items[0]).toMatchObject({
                oldDate: '2026-11-19',
                pagesChecked: 100,
                added: 1,
                removed: 2,
                changed: 3,
                cards: 4,
                reliabilityIssues: 11,
            });
            expect(result.items[0].publishedAt).toBeInstanceOf(Date);
        });

        it('pages with nextBefore equal to the last date when earlier days exist', async () => {
            const result = await query.listRuns({ limit: 2, before: null });
            expect(result.items.map((i) => i.date)).toEqual(['2026-11-26', '2026-11-24']);
            expect(result.nextBefore).toBe('2026-11-24');
        });

        it('returns days strictly before the cursor', async () => {
            const result = await query.listRuns({ limit: 30, before: '2026-11-24' });
            expect(result.items.map((i) => i.date)).toEqual(['2026-11-21', '2026-11-20']);
            expect(result.nextBefore).toBeNull();
        });

        it('has no nextBefore when the page ends exactly at the earliest day', async () => {
            const result = await query.listRuns({ limit: 2, before: '2026-11-24' });
            expect(result.items).toHaveLength(2);
            expect(result.nextBefore).toBeNull();
        });
    });

    describe('findPublishedRun', () => {
        it('finds a published day by date and by latest, not drafts or superseded', async () => {
            const older = await addRun({ date: '2026-11-24' });
            const newer = await addRun({ date: '2026-11-26', oldDate: '2026-11-24' });
            await addRun({ date: '2026-11-27', status: 'uploading' });
            await addRun({ date: '2026-11-25', status: 'superseded' });

            expect(must(await query.findPublishedRun('2026-11-24')).runId).toBe(older);
            const latest = must(await query.findPublishedRun('latest'));
            expect(latest.runId).toBe(newer);
            expect(latest).toMatchObject({
                date: '2026-11-26',
                oldDate: '2026-11-24',
                pagesChecked: 100,
            });
            expect(await query.findPublishedRun('2026-11-27')).toBeNull();
            expect(await query.findPublishedRun('2026-11-25')).toBeNull();
        });

        it('returns null for latest when nothing is published', async () => {
            await addRun({ date: '2026-11-27', status: 'uploading' });
            expect(await query.findPublishedRun('latest')).toBeNull();
        });

        it('returns the published run when a superseded run of the same date exists', async () => {
            await addRun({ date: '2026-11-26', status: 'superseded' });
            const published = await addRun({ date: '2026-11-26' });
            expect(must(await query.findPublishedRun('2026-11-26')).runId).toBe(published);
        });
    });

    describe('overview', () => {
        it('returns tabs, all five tags with zeros, sections and description shares', async () => {
            const runId = await addRun({
                date: '2026-11-26',
                oldDate: '2026-11-24',
                added: 2,
                removed: 1,
                changedPages: 5,
                cards: 3,
                notDownloaded: 1,
                doubtful: 2,
            });
            await addCard(runId, {
                key: 'k1',
                position: 0,
                tag: 'новый контент',
                section: '/about/a',
                summarySource: 'model',
            });
            await addCard(runId, {
                key: 'k2',
                position: 1,
                tag: 'новый контент',
                section: '/about/a',
                summarySource: 'template',
            });
            await addCard(runId, {
                key: 'k3',
                position: 2,
                tag: 'техническое',
                section: '/news/x',
                summarySource: 'none',
            });
            await addAdded(runId, 'https://s.ru/about/a/new1', '/about/a');
            await addAdded(runId, 'https://s.ru/blog/y/new2', '/blog/y');
            await addRemoved(runId, 'https://s.ru/news/x/old', '/news/x', 'http_404');

            const view = must(await query.overview(runId));
            expect(view).toMatchObject({
                date: '2026-11-26',
                oldDate: '2026-11-24',
                pagesChecked: 100,
            });
            expect(view.tabs).toEqual({
                changed: { pages: 5, cards: 3 },
                added: 2,
                removed: 1,
                reliability: 3,
            });
            expect(view.tags).toEqual([
                { tag: 'новый контент', cards: 2 },
                { tag: 'удалён контент', cards: 0 },
                { tag: 'изменён текст', cards: 0 },
                { tag: 'исправление ссылок', cards: 0 },
                { tag: 'техническое', cards: 1 },
            ]);
            expect(view.sections).toEqual([
                { section: '/about/a', changedCards: 2, added: 1, removed: 0 },
                { section: '/blog/y', changedCards: 0, added: 1, removed: 0 },
                { section: '/news/x', changedCards: 1, added: 0, removed: 1 },
            ]);
            expect(view.descriptions).toEqual({ model: 1, template: 1, none: 1 });
        });

        it('does not show a draft or a superseded run', async () => {
            const draft = await addRun({ date: '2026-11-27', status: 'uploading' });
            const old = await addRun({ date: '2026-11-25', status: 'superseded' });
            expect(await query.overview(draft)).toBeNull();
            expect(await query.overview(old)).toBeNull();
        });
    });

    describe('listCards', () => {
        let runId: string;
        beforeEach(async () => {
            runId = await addRun({ date: '2026-11-26', cards: 6 });
            // Порядок вставки намеренно перемешан: техническое первым.
            await addCard(runId, {
                key: 'tech',
                position: 0,
                tag: 'техническое',
                section: '/about/a',
                pages: [{ url: 'https://s.ru/about/a/p1' }],
            });
            await addCard(runId, {
                key: 'links',
                position: 1,
                tag: 'исправление ссылок',
                section: '/about-us/b',
                pages: [{ url: 'https://s.ru/about-us/b/p2' }],
            });
            await addCard(runId, {
                key: 'text2',
                position: 3,
                tag: 'изменён текст',
                section: '/about/education_articles',
                pages: [
                    { url: 'https://s.ru/other/z' },
                    { url: 'https://s.ru/about/education_articles/deep/page' },
                ],
                blocks: [
                    {
                        key: 'changed:0',
                        heading: 'Заголовок',
                        textDiff: {
                            removed_lines: ['старое'],
                            added_lines: ['Стал дизайнером'],
                            removed_total: 1,
                            added_total: 1,
                        },
                    },
                ],
                searchText: 'карточка text2 заголовок старое стал дизайнером',
                summary: 'Описание',
                summarySource: 'model',
                changesCount: 4,
            });
            await addCard(runId, {
                key: 'new1',
                position: 2,
                tag: 'новый контент',
                section: '/100%_off/x',
                pages: [{ url: 'https://s.ru/100%_off/x' }],
            });
            await addCard(runId, {
                key: 'new0',
                position: 1,
                tag: 'новый контент',
                section: '/news/n',
                pages: [{ url: 'https://s.ru/news/n/1' }],
            });
            await addCard(runId, {
                key: 'del',
                position: 0,
                tag: 'удалён контент',
                section: '/news/n',
                pages: [{ url: 'https://s.ru/news/n/2' }],
            });
            // Другие прогоны не примешиваются.
            const other = await addRun({ date: '2026-11-24' });
            await addCard(other, { key: 'foreign', position: 0 });
        });

        const ids = async (
            filter: Parameters<SlonikSiteMonitorReportQuery['listCards']>[1],
            page = { page: 1, pageSize: 50 },
        ): Promise<string[]> =>
            (await query.listCards(runId, filter, page)).items.map((item) => item.id);

        it('orders by tag rank then monitor position, technical last', async () => {
            const result = await ids({});
            expect(result).toEqual(['del', 'new0', 'new1', 'text2', 'links', 'tech']);
            expect(result[result.length - 1]).toBe('tech');
        });

        it('returns list item fields, total and totalAll', async () => {
            const result = await query.listCards(
                runId,
                { tags: ['изменён текст'] },
                {
                    page: 1,
                    pageSize: 50,
                },
            );
            expect(result.total).toBe(1);
            expect(result.totalAll).toBe(6);
            expect(result.items[0]).toEqual({
                id: 'text2',
                title: 'Карточка text2',
                url: 'https://s.ru/other/z',
                pagesCount: 2,
                section: '/about/education_articles',
                tag: 'изменён текст',
                summary: 'Описание',
                summarySource: 'model',
                changesCount: 4,
                shotsCount: 0,
            });
        });

        it('filters by a set of tags', async () => {
            expect(await ids({ tags: ['техническое', 'исправление ссылок'] })).toEqual([
                'links',
                'tech',
            ]);
        });

        it('keeps only substantive tags for substantive=true', async () => {
            const result = await ids({ substantive: true });
            expect(result).toEqual(['del', 'new0', 'new1', 'text2']);
        });

        it('combines filters with AND', async () => {
            expect(await ids({ substantive: true, tags: ['техническое'] })).toEqual([]);
        });

        it('finds a word that only occurs in a block line, ignoring case', async () => {
            expect(await ids({ q: 'ДИЗАЙНЕР' })).toEqual(['text2']);
        });

        it('treats LIKE wildcards in q literally', async () => {
            expect(await ids({ q: '%%' })).toEqual([]);
            expect(await ids({ q: 'te_t' })).toEqual([]);
        });

        it('filters by section on segment boundaries, any page of the card', async () => {
            expect(await ids({ section: '/about/education_articles' })).toEqual(['text2']);
            expect(await ids({ section: '/about' })).toEqual(['text2', 'tech']);
            expect(await ids({ section: '/about-us' })).toEqual(['links']);
        });

        it('escapes LIKE wildcards in section', async () => {
            expect(await ids({ section: '/100%_off' })).toEqual(['new1']);
            expect(await ids({ section: '/%' })).toEqual([]);
            expect(await ids({ section: '/_bout' })).toEqual([]);
        });

        it('paginates after filtering and keeps totals', async () => {
            const result = await query.listCards(runId, {}, { page: 2, pageSize: 4 });
            expect(result.items.map((i) => i.id)).toEqual(['links', 'tech']);
            expect(result.total).toBe(6);
            expect(result.totalAll).toBe(6);
        });

        it('counts uploaded shots in shotsCount', async () => {
            const withShots = await addCard(runId, {
                key: 'shots',
                position: 9,
                tag: 'новый контент',
                blocks: [
                    {
                        key: 'changed:0',
                        shots: [
                            { side: 'old', objectKey: 'k/old.png' },
                            { side: 'new', unavailable: 'render_error' },
                        ],
                    },
                    { key: 'added:0', shots: [{ side: 'new', objectKey: 'k/new.png' }] },
                ],
            });
            expect(withShots).toBeTruthy();
            const result = await query.listCards(runId, { q: 'shots' }, { page: 1, pageSize: 5 });
            expect(result.items[0].shotsCount).toBe(2);
        });

        it('returns nothing for a draft run', async () => {
            const draft = await addRun({ date: '2026-11-27', status: 'uploading' });
            await addCard(draft, { key: 'd', position: 0 });
            const result = await query.listCards(draft, {}, { page: 1, pageSize: 10 });
            expect(result).toEqual({ items: [], total: 0, totalAll: 0 });
        });
    });

    describe('getCard', () => {
        it('returns pages, meta, blocks with link pairs and shot states', async () => {
            const runId = await addRun({ date: '2026-11-26' });
            const rowId = await addCard(runId, {
                key: 'k1',
                position: 0,
                pages: [
                    { url: 'https://s.ru/a', title: 'Первая' },
                    { url: 'https://s.ru/b', title: 'Вторая' },
                ],
                meta: [{ field: 'title', old: 'x', new: 'y' }],
                outside: { removed: ['o'] },
                blocks: [
                    {
                        key: 'changed:0',
                        heading: 'H',
                        label: 'L',
                        textDiff: {
                            removed_lines: ['было'],
                            added_lines: ['стало'],
                            removed_total: 3,
                            added_total: 4,
                        },
                        links: {
                            removed: [
                                { text: 'Подробнее', href: '/a' },
                                { text: 'Другая', href: '/c' },
                            ],
                            added: [{ text: 'Подробнее', href: '/b' }],
                        },
                        shots: [
                            { side: 'old', unavailable: 'no_old_html' },
                            { side: 'new', objectKey: 'site-monitor/r/k1/changed:0-new.png' },
                        ],
                    },
                    {
                        key: 'added:0',
                        lines: 2,
                        preview: 'pv',
                        textLines: ['a', 'b'],
                        images: 3,
                        shots: [{ side: 'new' }],
                    },
                    {
                        key: 'removed:0',
                        images: { removed: 1, added: 0 },
                        shots: [{ side: 'old', unavailable: 'expired' }],
                    },
                ],
            });

            const card = must(await query.getCard(runId, 'k1'));
            expect(card.id).toBe('k1');
            expect(card.rowId).toBe(rowId);
            expect(card.pages).toEqual([
                { url: 'https://s.ru/a', title: 'Первая' },
                { url: 'https://s.ru/b', title: 'Вторая' },
            ]);
            expect(card.meta).toEqual([{ field: 'title', old: 'x', new: 'y' }]);
            expect(card.outside).toEqual({ removed: ['o'] });
            expect(card.blocks.map((b) => b.key)).toEqual(['changed:0', 'added:0', 'removed:0']);

            const [changed, added, removed] = card.blocks;
            expect(changed.text).toEqual({
                removedLines: ['было'],
                addedLines: ['стало'],
                removedTotal: 3,
                addedTotal: 4,
            });
            expect(changed.links).toEqual({
                pairs: [{ text: 'Подробнее', old: '/a', new: '/b' }],
                removed: [{ text: 'Другая', href: '/c' }],
                added: [],
            });
            expect(changed.shots).toEqual({
                old: { status: 'unavailable', reason: 'no_old_html' },
                new: { status: 'available' },
            });
            expect(added).toMatchObject({ kind: 'added', lines: 2, preview: 'pv', images: 3 });
            expect(added.text).toBeNull();
            expect(added.links).toBeNull();
            expect(added.shots).toEqual({
                old: null,
                new: { status: 'unavailable', reason: 'not_uploaded' },
            });
            expect(removed.images).toEqual({ removed: 1, added: 0 });
            expect(removed.shots).toEqual({
                old: { status: 'unavailable', reason: 'expired' },
                new: null,
            });
        });

        it('returns null for an unknown card, a card of another run or a draft', async () => {
            const runId = await addRun({ date: '2026-11-26' });
            const other = await addRun({ date: '2026-11-24' });
            await addCard(other, { key: 'only-other', position: 0 });
            const draft = await addRun({ date: '2026-11-27', status: 'uploading' });
            await addCard(draft, { key: 'in-draft', position: 0 });
            expect(await query.getCard(runId, 'missing')).toBeNull();
            expect(await query.getCard(runId, 'only-other')).toBeNull();
            expect(await query.getCard(draft, 'in-draft')).toBeNull();
        });
    });

    describe('added and removed pages', () => {
        let runId: string;
        beforeEach(async () => {
            runId = await addRun({ date: '2026-11-26' });
            await addAdded(runId, 'https://s.ru/news/b/2', '/news/b', 'Вторая');
            await addAdded(runId, 'https://s.ru/about/a/9', '/about/a', 'Девятая');
            await addAdded(runId, 'https://s.ru/news/b/1', '/news/b', 'Первая');
            await addAdded(runId, 'https://s.ru/about-us/c', '/about-us/c', null);
            await addRemoved(runId, 'https://s.ru/x/y/2', '/x/y', 'http_404', 'Вторая');
            await addRemoved(runId, 'https://s.ru/x/y/1', '/x/y', 'http_410', 'Первая');
            await addRemoved(runId, 'https://s.ru/a/b/1', '/a/b', 'http_404', 'Другая');
        });

        it('sorts added pages by section then url, with per-section counts', async () => {
            const view = await query.listAddedPages(runId, {});
            expect(view.items.map((i) => i.url)).toEqual([
                'https://s.ru/about-us/c',
                'https://s.ru/about/a/9',
                'https://s.ru/news/b/1',
                'https://s.ru/news/b/2',
            ]);
            expect(view.items[2]).toEqual({
                url: 'https://s.ru/news/b/1',
                title: 'Первая',
                section: '/news/b',
                lastmod: '2026-11-26',
                preview: 'prev',
            });
            expect(view.sections).toEqual([
                { section: '/about-us/c', count: 1 },
                { section: '/about/a', count: 1 },
                { section: '/news/b', count: 2 },
            ]);
        });

        it('filters added by section and q while sections stay unfiltered', async () => {
            const bySection = await query.listAddedPages(runId, { section: '/news' });
            expect(bySection.items).toHaveLength(2);
            expect(bySection.sections).toHaveLength(3);

            const byQ = await query.listAddedPages(runId, { q: 'ДЕВЯТ' });
            expect(byQ.items.map((i) => i.url)).toEqual(['https://s.ru/about/a/9']);
            const byUrl = await query.listAddedPages(runId, { q: 'about-us' });
            expect(byUrl.items).toHaveLength(1);
            expect(byUrl.sections).toHaveLength(3);

            const boundary = await query.listAddedPages(runId, { section: '/about' });
            expect(boundary.items.map((i) => i.url)).toEqual(['https://s.ru/about/a/9']);
        });

        it('filters removed by reason and keeps sections and reasons for the whole day', async () => {
            const view = await query.listRemovedPages(runId, { reason: 'http_404' });
            expect(view.items.map((i) => i.url)).toEqual([
                'https://s.ru/a/b/1',
                'https://s.ru/x/y/2',
            ]);
            expect(view.items[0]).toEqual({
                url: 'https://s.ru/a/b/1',
                title: 'Другая',
                section: '/a/b',
                reason: 'http_404',
            });
            expect(view.reasons).toEqual([
                { reason: 'http_404', count: 2 },
                { reason: 'http_410', count: 1 },
            ]);
            expect(view.sections).toEqual([
                { section: '/a/b', count: 1 },
                { section: '/x/y', count: 2 },
            ]);
        });

        it('filters removed by section and q', async () => {
            const view = await query.listRemovedPages(runId, { section: '/x', q: 'втор' });
            expect(view.items.map((i) => i.url)).toEqual(['https://s.ru/x/y/2']);
            expect(view.reasons).toHaveLength(2);
        });

        it('returns empty lists for a draft run', async () => {
            const draft = await addRun({ date: '2026-11-27', status: 'uploading' });
            await addAdded(draft, 'https://s.ru/z/z/1', '/z/z');
            expect((await query.listAddedPages(draft, {})).items).toEqual([]);
            expect((await query.listRemovedPages(draft, {})).items).toEqual([]);
        });
    });

    describe('reliability', () => {
        it('returns not downloaded, doubtful, shared counters and description shares', async () => {
            const runId = await addRun({ date: '2026-11-26', notDownloaded: 1, doubtful: 1 });
            await client.query(
                `INSERT INTO site_monitor_reliability_pages
                   (run_id, kind, url, title, result, http_status, reasons)
                 VALUES ($1,'not_downloaded','https://s.ru/express_professions','Экспресс',
                         'unreachable',500,NULL),
                        ($1,'doubtful','https://s.ru/d','Сомнительная',NULL,NULL,$2)`,
                [runId, JSON.stringify([{ code: 'shrunk', text: 'Страница сильно уменьшилась' }])],
            );
            await addCard(runId, { key: 'k', position: 0, summarySource: 'model' });
            await addCard(runId, { key: 'k2', position: 1, summarySource: 'none' });

            const view = must(await query.reliability(runId));
            expect(view.notDownloaded).toEqual([
                {
                    url: 'https://s.ru/express_professions',
                    title: 'Экспресс',
                    result: 'unreachable',
                    httpStatus: 500,
                },
            ]);
            expect(view.doubtful).toEqual([
                {
                    url: 'https://s.ru/d',
                    title: 'Сомнительная',
                    reasons: [{ code: 'shrunk', text: 'Страница сильно уменьшилась' }],
                },
            ]);
            expect(view.sharedFiltered).toEqual({ appeared: 3, disappeared: 2, pagesTotal: 7 });
            expect(view.ignoredByRules).toBe(4);
            expect(view.descriptions).toEqual({ model: 1, template: 0, none: 1 });
        });

        it('returns null for a draft run', async () => {
            const draft = await addRun({ date: '2026-11-27', status: 'uploading' });
            expect(await query.reliability(draft)).toBeNull();
        });
    });
});
