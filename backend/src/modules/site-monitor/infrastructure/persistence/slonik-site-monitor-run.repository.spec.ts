import { createHash, randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { BlockKey } from '../../domain/block-key';
import { CardKey } from '../../domain/card-key';
import { ChangeCard } from '../../domain/change-card';
import { ChangeTag } from '../../domain/change-tag';
import { MonitorRun } from '../../domain/monitor-run';
import { ReportDate } from '../../domain/report-date';
import { RunDraft } from '../../domain/run-draft';
import { SlonikSiteMonitorRunRepository } from './slonik-site-monitor-run.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-11-26T08:00:00.000Z');
const key = (n: number): CardKey =>
    CardKey.parse(createHash('sha256').update(String(n)).digest('hex'));

function makeCard(
    n: number,
    blockKinds: ('changed' | 'added' | 'removed')[] = ['changed'],
): ChangeCard {
    return ChangeCard.create({
        key: key(n),
        position: n,
        tag: ChangeTag.parse(n % 2 === 0 ? 'изменён текст' : 'техническое'),
        title: `Карточка ${String(n)} «кавычки»`,
        pages: [
            {
                url: `https://synergy.ru/about/p${String(n)}/`,
                path: `/about/p${String(n)}`,
                title: 'О нас',
            },
            {
                url: `https://synergy.ru/about/q${String(n)}`,
                path: `/about/q${String(n)}`,
                title: 'Ещё',
            },
        ],
        section: '/about',
        searchText: `карточка ${String(n)} «кавычки»\nо нас`,
        summary: n % 3 === 0 ? null : 'Описание',
        summarySource: n % 3 === 0 ? 'none' : 'model',
        changesCount: 2,
        meta: [{ field: 'title', old: 'a', new: 'b' }],
        outside: n === 1 ? { text: 'вне' } : null,
        blocks: blockKinds.map((kind, i) => ({
            key: BlockKey.create(kind, i),
            kind,
            title: 'Блок',
            heading: 'Заголовок блока',
            label: 'метка',
            textDiff: { removedLines: ['x'], addedLines: ['y'], removedTotal: 1, addedTotal: 1 },
            lines: 3,
            preview: 'превью',
            textLines: ['x', 'y'],
            links: null,
            images: 2,
        })),
    });
}

const DRAFT_EXTRAS = {
    pagesAdded: [
        {
            url: 'https://synergy.ru/new/a',
            title: 'Новая',
            path: '/new/a',
            section: '/new/a',
            lastmod: '2026-11-25',
            preview: 'p',
        },
    ],
    pagesRemoved: [
        {
            url: 'https://synergy.ru/old/a',
            title: 'Старая',
            path: '/old/a',
            section: '/old/a',
            reason: 'http_404' as const,
        },
    ],
    reliabilityPages: [
        {
            kind: 'not_downloaded' as const,
            url: 'https://synergy.ru/bad',
            title: 'Плохая',
            result: 'timeout',
            httpStatus: 500,
            reasons: [],
        },
        {
            kind: 'doubtful' as const,
            url: 'https://synergy.ru/maybe',
            title: 'Сомнительная',
            result: null,
            httpStatus: null,
            reasons: [{ code: 'x', text: 'причина' }],
        },
    ],
};

describe.skipIf(adminUrl === undefined)('SlonikSiteMonitorRunRepository', () => {
    const dbName = `sm_run_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repo: SlonikSiteMonitorRunRepository;

    const newRun = (
        draft: RunDraft,
        date = '2026-11-26',
        shots: { card: ChangeCard; unavailable?: 'no_old_html' | null }[] = [],
    ): MonitorRun =>
        MonitorRun.createUploading({
            id: randomUUID(),
            date: ReportDate.parse(date),
            oldDate: ReportDate.parse('2026-11-24'),
            header: {
                pagesChecked: 13346,
                added: draft.pagesAdded.length,
                removed: draft.pagesRemoved.length,
                changedPages: 446,
                cards: draft.cards.length,
                sharedFiltered: { appeared: 1, disappeared: 2, pagesTotal: 3 },
                ignoredByRules: 4,
            },
            reliabilitySummary: { notDownloaded: 1, doubtful: 1 },
            now: T0,
            shots: shots.flatMap(({ card, unavailable }) =>
                card.blocks.map((b) => ({
                    cardKey: card.key,
                    blockKey: b.key,
                    side: b.kind === 'added' ? ('new' as const) : ('old' as const),
                    unavailable: unavailable ?? null,
                })),
            ),
        });

    const count = async (table: string): Promise<number> =>
        Number((await client.query<{ c: string }>(`SELECT count(*) AS c FROM ${table}`)).rows[0].c);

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
        repo = new SlonikSiteMonitorRunRepository(
            new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } })),
        );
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

    it('createDraft writes every table and findById restores the run', async () => {
        const cards = [makeCard(1, ['changed', 'added']), makeCard(2)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [
            { card: cards[0] },
            { card: cards[1], unavailable: 'no_old_html' },
        ]);
        await repo.createDraft(run, draft);

        expect(await count('site_monitor_cards')).toBe(2);
        expect(await count('site_monitor_card_pages')).toBe(4);
        expect(await count('site_monitor_card_blocks')).toBe(3);
        expect(await count('site_monitor_block_shots')).toBe(3);
        expect(await count('site_monitor_pages_added')).toBe(1);
        expect(await count('site_monitor_pages_removed')).toBe(1);
        expect(await count('site_monitor_reliability_pages')).toBe(2);
        const card = (
            await client.query<{
                tag_rank: number;
                first_url: string;
                pages_count: number;
                section: string;
                search_text: string;
            }>(
                `SELECT tag_rank, first_url, pages_count, section, search_text FROM site_monitor_cards WHERE card_key = $1`,
                [cards[0].key.value],
            )
        ).rows[0];
        expect(card.tag_rank).toBe(2);
        expect(card.pages_count).toBe(2);
        expect(card.first_url).toBe('https://synergy.ru/about/p1/');
        expect(card.search_text).toBe(card.search_text.toLowerCase());
        expect(card.search_text).toContain('карточка 1');
        const path = (
            await client.query<{ path: string }>(
                `SELECT path FROM site_monitor_card_pages ORDER BY path LIMIT 1`,
            )
        ).rows[0];
        expect(path.path).toBe('/about/p1');

        const found = await repo.findById(run.id);
        expect(found?.status).toBe('uploading');
        expect(found?.date.value).toBe('2026-11-26');
        expect(found?.oldDate?.value).toBe('2026-11-24');
        expect(found?.header).toEqual(run.header);
        expect(found?.reliabilitySummary).toEqual({ notDownloaded: 1, doubtful: 1 });
        expect(found?.createdAt.getTime()).toBe(T0.getTime());
        expect(found?.shots).toHaveLength(3);
        const unavailable = found?.shots.filter((s) => s.unavailable === 'no_old_html');
        expect(unavailable).toHaveLength(1);
        expect(found?.shots.filter((s) => s.expected)).toHaveLength(2);
    });

    it('createDraft is atomic: a failure leaves no rows', async () => {
        const draft = RunDraft.create({ cards: [makeCard(1)], ...DRAFT_EXTRAS });
        const run = newRun(draft);
        await repo.createDraft(run, draft);
        // второй прогон с тем же id нарушает PK уже после вставки карточек в той же транзакции
        const dup = MonitorRun.restore({
            id: run.id,
            date: ReportDate.parse('2026-11-27'),
            oldDate: null,
            status: 'uploading',
            header: run.header,
            reliabilitySummary: run.reliabilitySummary,
            createdAt: T0,
            publishedAt: null,
            shotsPurgedAt: null,
            shots: [],
        });
        await expect(
            repo.createDraft(dup, RunDraft.create({ cards: [makeCard(9)], ...DRAFT_EXTRAS })),
        ).rejects.toThrow();
        expect(await count('site_monitor_runs')).toBe(1);
        expect(await count('site_monitor_cards')).toBe(1);
    });

    it('writes 309 cards with blocks quickly', async () => {
        const cards = Array.from({ length: 309 }, (_, i) =>
            makeCard(i + 1, ['changed', 'changed', 'added']),
        );
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(
            draft,
            '2026-11-26',
            cards.map((card) => ({ card })),
        );
        const started = Date.now();
        await repo.createDraft(run, draft);
        expect(Date.now() - started).toBeLessThan(5000);
        expect(await count('site_monitor_cards')).toBe(309);
        expect(await count('site_monitor_card_blocks')).toBe(927);
        expect(await count('site_monitor_block_shots')).toBe(927);
    });

    it('findById returns null for unknown or malformed id', async () => {
        expect(await repo.findById(randomUUID())).toBeNull();
        expect(await repo.findById('not-a-uuid')).toBeNull();
    });

    it('findPublishedByDate ignores drafts and superseded runs', async () => {
        const draft = RunDraft.create({ cards: [makeCard(1)], ...DRAFT_EXTRAS });
        const run = newRun(draft);
        await repo.createDraft(run, draft);
        expect(await repo.findPublishedByDate(ReportDate.parse('2026-11-26'))).toBeNull();
        run.publish(new Date('2026-11-26T09:00:00Z'));
        await repo.save(run);
        const found = await repo.findPublishedByDate(ReportDate.parse('2026-11-26'));
        expect(found?.id).toBe(run.id);
        expect(found?.publishedAt?.getTime()).toBe(new Date('2026-11-26T09:00:00Z').getTime());
        run.supersede();
        await repo.save(run);
        expect(await repo.findPublishedByDate(ReportDate.parse('2026-11-26'))).toBeNull();
    });

    it('save writes accepted shots and marks missing ones not_uploaded on publish', async () => {
        const cards = [makeCard(1, ['changed', 'added'])];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        run.acceptShot(
            cards[0].key,
            BlockKey.parse('changed:0'),
            'old',
            'site-monitor/x/o.png',
            1234,
        );
        await repo.save(run);
        let found = await repo.findById(run.id);
        const uploaded = found?.shots.find((s) => s.objectKey !== null);
        expect(uploaded?.blockKey.value).toBe('changed:0');
        expect(uploaded?.sizeBytes).toBe(1234);

        const result = run.publish(new Date('2026-11-26T09:00:00Z'));
        expect(result.missingShots).toBe(1);
        await repo.save(run);
        found = await repo.findById(run.id);
        expect(found?.status).toBe('published');
        expect(found?.shots.filter((s) => s.unavailable === 'not_uploaded')).toHaveLength(1);
        expect(found?.shots.find((s) => s.objectKey !== null)?.unavailable).toBeNull();
    });

    it('createDraft keeps the block title separate from the heading', async () => {
        const cards = [makeCard(1)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        await repo.createDraft(newRun(draft, '2026-11-26', [{ card: cards[0] }]), draft);

        const row = (
            await client.query<{ title: string; heading: string }>(
                'SELECT title, heading FROM site_monitor_card_blocks',
            )
        ).rows[0];
        expect(row).toEqual({ title: 'Блок', heading: 'Заголовок блока' });
    });

    it('recordShot keeps shots accepted by parallel uploads', async () => {
        const cards = [makeCard(1, ['changed', 'added'])];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        const base = { runId: run.id, cardKey: cards[0].key.value };

        const results = await Promise.all([
            repo.recordShot({
                ...base,
                blockKey: 'changed:0',
                side: 'old',
                objectKey: 'k/a',
                sizeBytes: 1,
            }),
            repo.recordShot({
                ...base,
                blockKey: 'added:1',
                side: 'new',
                objectKey: 'k/b',
                sizeBytes: 2,
            }),
        ]);

        expect(results).toEqual([{ previousObjectKey: null }, { previousObjectKey: null }]);
        const found = await repo.findById(run.id);
        expect(found?.shots.map((s) => s.objectKey).sort()).toEqual(['k/a', 'k/b']);
    });

    it('recordShot does not roll back a published run or touch its shots', async () => {
        const cards = [makeCard(1)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        run.publish(new Date('2026-11-26T09:00:00Z'));
        await repo.save(run);

        const recorded = await repo.recordShot({
            runId: run.id,
            cardKey: cards[0].key.value,
            blockKey: 'changed:0',
            side: 'old',
            objectKey: 'k/late',
            sizeBytes: 1,
        });

        expect(recorded).toBeNull();
        const found = await repo.findById(run.id);
        expect(found?.status).toBe('published');
        expect(found?.publishedAt).not.toBeNull();
        expect(found?.shots[0].objectKey).toBeNull();
    });

    it('recordShot switches object_key atomically and returns the previous one', async () => {
        const cards = [makeCard(1)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        const base = {
            runId: run.id,
            cardKey: cards[0].key.value,
            blockKey: 'changed:0',
            side: 'old',
        };

        const first = await repo.recordShot({ ...base, objectKey: 'k/1', sizeBytes: 1 });
        const second = await repo.recordShot({ ...base, objectKey: 'k/2', sizeBytes: 2 });

        expect(first).toEqual({ previousObjectKey: null });
        expect(second).toEqual({ previousObjectKey: 'k/1' });
        const shot = (await repo.findById(run.id))?.shots[0];
        expect(shot?.objectKey).toBe('k/2');
        expect(shot?.sizeBytes).toBe(2);
    });

    it('recordShot after publish leaves the published shot object_key unchanged', async () => {
        const cards = [makeCard(1)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        const base = {
            runId: run.id,
            cardKey: cards[0].key.value,
            blockKey: 'changed:0',
            side: 'old',
        };
        await repo.recordShot({ ...base, objectKey: 'k/published', sizeBytes: 1 });
        const loaded = await repo.findById(run.id);
        loaded?.publish(new Date('2026-11-26T09:00:00Z'));
        if (loaded !== null) await repo.save(loaded);

        const late = await repo.recordShot({ ...base, objectKey: 'k/late', sizeBytes: 9 });

        expect(late).toBeNull();
        expect((await repo.findById(run.id))?.shots[0].objectKey).toBe('k/published');
    });

    it('recordShot rejects an unexpected shot', async () => {
        const cards = [makeCard(1)];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);

        const recorded = await repo.recordShot({
            runId: run.id,
            cardKey: cards[0].key.value,
            blockKey: 'changed:9',
            side: 'old',
            objectKey: 'k/x',
            sizeBytes: 1,
        });

        expect(recorded).toBeNull();
    });

    it('the partial unique index allows one published run per date', async () => {
        const first = RunDraft.create({ cards: [makeCard(1)], ...DRAFT_EXTRAS });
        const a = newRun(first);
        const b = newRun(first);
        await repo.createDraft(a, first);
        await repo.createDraft(b, first);
        a.publish(T0);
        await repo.save(a);
        b.publish(T0);
        await expect(repo.save(b)).rejects.toThrow();
        a.supersede();
        await repo.save(a);
        await repo.save(b);
        expect((await repo.findPublishedByDate(ReportDate.parse('2026-11-26')))?.id).toBe(b.id);
    });

    it('deleteRun cascades to all child tables', async () => {
        const cards = [makeCard(1, ['changed', 'added'])];
        const draft = RunDraft.create({ cards, ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-11-26', [{ card: cards[0] }]);
        await repo.createDraft(run, draft);
        await repo.deleteRun(run.id);
        for (const table of [
            'site_monitor_runs',
            'site_monitor_cards',
            'site_monitor_card_pages',
            'site_monitor_card_blocks',
            'site_monitor_block_shots',
            'site_monitor_pages_added',
            'site_monitor_pages_removed',
            'site_monitor_reliability_pages',
        ]) {
            expect(await count(table), table).toBe(0);
        }
        expect(await repo.findById(run.id)).toBeNull();
    });

    it('findStale returns old drafts, superseded runs and published runs past retention', async () => {
        const draft = RunDraft.create({ cards: [makeCard(1)], ...DRAFT_EXTRAS });
        const mk = async (
            date: string,
            createdAt: Date,
            transition: 'none' | 'published' | 'superseded',
        ): Promise<string> => {
            const run = MonitorRun.createUploading({
                ...{
                    id: randomUUID(),
                    date: ReportDate.parse(date),
                    oldDate: null,
                    header: newRun(draft).header,
                    reliabilitySummary: { notDownloaded: 0, doubtful: 0 },
                    now: createdAt,
                    shots: [],
                },
            });
            await repo.createDraft(run, draft);
            if (transition !== 'none') {
                run.publish(createdAt);
                if (transition === 'superseded') run.supersede();
                await repo.save(run);
            }
            return run.id;
        };
        const oldDraft = await mk('2026-11-01', new Date('2026-11-24T00:00:00Z'), 'none');
        await mk('2026-11-02', new Date('2026-11-26T07:00:00Z'), 'none');
        const superseded = await mk('2026-11-03', T0, 'superseded');
        const oldPublished = await mk('2026-06-01', T0, 'published');
        await mk('2026-11-20', T0, 'published');

        const stale = await repo.findStale({
            uploadingBefore: new Date('2026-11-25T08:00:00Z'),
            supersededAny: true,
            publishedShotsBefore: ReportDate.parse('2026-08-28'),
        });
        expect(stale.drafts).toEqual([oldDraft]);
        expect(stale.superseded).toEqual([superseded]);
        expect(stale.expiredShots).toEqual([oldPublished]);
    });

    it('findStale skips published runs whose shots are already purged', async () => {
        const draft = RunDraft.create({ cards: [makeCard(1)], ...DRAFT_EXTRAS });
        const run = newRun(draft, '2026-06-01');
        await repo.createDraft(run, draft);
        run.publish(T0);
        await repo.save(run);
        await client.query('UPDATE site_monitor_runs SET shots_purged_at = now() WHERE id = $1', [
            run.id,
        ]);
        const stale = await repo.findStale({
            uploadingBefore: T0,
            supersededAny: true,
            publishedShotsBefore: ReportDate.parse('2026-08-28'),
        });
        expect(stale.expiredShots).toEqual([]);
    });
});
