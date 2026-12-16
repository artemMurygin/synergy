/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/restrict-plus-operands, @typescript-eslint/explicit-function-return-type -- tool answers are parsed JSON */
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import { GetPageHistoryUseCase } from '../../application/get-page-history.use-case';
import { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../../application/list-runs.use-case';
import type { RunAnalyticsQueryUseCase } from '../../application/run-analytics-query.use-case';
import { SiteMonitorReportQueryPort } from '../../application/ports/site-monitor-report-query.port';
import { SearchChangesInPeriodUseCase } from '../../application/search-changes-in-period.use-case';
import { NOW, testSettings } from '../../application/test-doubles';
import type {
    BlockView,
    CardDetailView,
    PageHistoryItemView,
    PublishedRunView,
    RunListItemView,
} from '../../application/views/site-monitor-report.views';
import { Clock } from '../../domain/ports/clock.port';
import { ShotUrlSignerPort } from '../../domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';
import { JwtShotUrlSigner } from '../../infrastructure/jwt/jwt-shot-url-signer';
import { createSiteMonitorTools, SITE_MONITOR_TOOL_NAMES } from './site-monitor-tools';

class Access extends SiteMonitorAccessPort {
    allowed = true;
    readonly asked: string[] = [];
    async canRead(userId: string): Promise<boolean> {
        this.asked.push(userId);
        return Promise.resolve(this.allowed);
    }
}

class Clk extends Clock {
    now(): Date {
        return NOW;
    }
}

class FakeSigner extends ShotUrlSignerPort {
    sign(): string {
        return 'tok';
    }
    verify(): null {
        return null;
    }
}

const RUN: PublishedRunView = {
    runId: 'run-1',
    date: '2026-11-30',
    oldDate: '2026-11-28',
    pagesChecked: 100,
    publishedAt: NOW,
};

function runItem(date: string): RunListItemView {
    return {
        date,
        oldDate: null,
        pagesChecked: 100,
        added: 1,
        removed: 2,
        changed: 3,
        cards: 4,
        reliabilityIssues: 0,
        publishedAt: NOW,
    };
}

function block(partial: Partial<BlockView>): BlockView {
    return {
        key: 'b1',
        kind: 'changed',
        title: 't',
        heading: null,
        label: null,
        text: null,
        lines: null,
        preview: null,
        textLines: null,
        links: null,
        images: null,
        shots: { old: { status: 'available' }, new: { status: 'available' } },
        ...partial,
    };
}

function cardDetail(blocks: BlockView[]): CardDetailView {
    return {
        id: 'card-1',
        rowId: 'row-1',
        title: 'Карточка',
        url: 'https://synergy.ru/media',
        pagesCount: 1,
        section: '/media',
        tag: 'изменён текст',
        summary: 'Описание',
        summarySource: 'model',
        changesCount: 1,
        shotsCount: 2,
        pages: [{ url: 'https://synergy.ru/media', title: 'Медиа' }],
        meta: [],
        blocks,
        outside: null,
    };
}

class Query extends SiteMonitorReportQueryPort {
    calls: { method: string; args: unknown[] }[] = [];
    run: PublishedRunView | null = RUN;
    runs: RunListItemView[] = [runItem('2026-11-30'), runItem('2026-11-27'), runItem('2026-10-01')];
    detail: CardDetailView | null = cardDetail([block({})]);
    history: PageHistoryItemView[] = [];
    historyTotal: number | null = null;
    overviewSections: { section: string; changedCards: number; added: number; removed: number }[] =
        [];
    addedSections = [{ section: '/p', count: 40 }];
    removedSections = [{ section: '/old', count: 1 }];
    bySection = Array.from({ length: 25 }, (_v, i) => ({ section: `/s${String(i)}`, cards: 1 }));
    notDownloaded: {
        url: string;
        title: string | null;
        result: string | null;
        httpStatus: number | null;
    }[] = [];
    searchCount = 1;
    addedItems = Array.from({ length: 40 }, (_v, i) => ({
        url: `https://synergy.ru/p${String(i)}`,
        title: `P${String(i)}`,
        section: '/p',
        lastmod: null,
        preview: null,
    }));

    private rec<T>(method: string, args: unknown[], value: T): Promise<T> {
        this.calls.push({ method, args });
        return Promise.resolve(value);
    }
    listRuns(input: { limit: number; before: string | null }) {
        const all = this.runs.filter((r) => input.before === null || r.date < input.before);
        const items = all.slice(0, input.limit);
        const nextBefore = all.length > items.length ? items[items.length - 1].date : null;
        return this.rec('listRuns', [input], { items, nextBefore });
    }
    findPublishedRun(date: string) {
        return this.rec('findPublishedRun', [date], this.run);
    }
    overview() {
        return this.rec('overview', [], {
            ...RUN,
            tabs: { changed: { pages: 1, cards: 1 }, added: 0, removed: 0, reliability: 0 },
            tags: [],
            sections: this.overviewSections,
            descriptions: { model: 1, template: 0, none: 0 },
        });
    }
    listCards() {
        return this.rec('listCards', [], { items: [], total: 0, totalAll: 0 });
    }
    getCard(runId: string, key: string) {
        return this.rec('getCard', [runId, key], this.detail);
    }
    listAddedPages() {
        return this.rec('listAddedPages', [], {
            items: this.addedItems,
            sections: this.addedSections,
        });
    }
    listRemovedPages(_runId: string, filter: unknown) {
        return this.rec('listRemovedPages', [filter], {
            items: [
                {
                    url: 'https://synergy.ru/old',
                    title: null,
                    section: '/old',
                    reason: 'http_404' as const,
                },
            ],
            sections: this.removedSections,
            reasons: [{ reason: 'http_404' as const, count: 1 }],
        });
    }
    reliability() {
        return this.rec('reliability', [], {
            notDownloaded: this.notDownloaded,
            doubtful: [],
            sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
            ignoredByRules: 0,
            descriptions: { model: 1, template: 0, none: 0 },
        });
    }
    findPublishedShot() {
        return this.rec('findPublishedShot', [], null);
    }
    searchChangesInPeriod(input: { limit: number }) {
        const all = Array.from({ length: this.searchCount }, (_v, i) => ({
            id: `c${String(i + 1)}`,
            title: 'T',
            url: 'https://synergy.ru/a',
            pagesCount: 1,
            section: '/a',
            tag: 'изменён текст' as const,
            summary: 'Описание изменения '.repeat(10),
            summarySource: 'none' as const,
            changesCount: 1,
            shotsCount: 1,
            date: '2026-11-30',
        }));
        const items = all.slice(0, input.limit);
        return this.rec('searchChangesInPeriod', [input], {
            items,
            next:
                all.length > items.length
                    ? { date: '2026-11-30', tagRank: 0, position: items.length, cardKey: 'k' }
                    : null,
            aggregates: {
                byDate: [{ date: '2026-11-30', cards: 1 }],
                byTag: [{ tag: 'изменён текст' as const, cards: 1 }],
                bySection: this.bySection,
            },
        });
    }
    pageHistory(input: unknown) {
        return this.rec('pageHistory', [input], {
            items: this.history,
            total: this.historyTotal ?? this.history.length,
        });
    }
}

function setup(
    options: { portalUrl?: string | null; signer?: ShotUrlSignerPort; max?: number } = {},
) {
    const access = new Access();
    const query = new Query();
    const signer = options.signer ?? new FakeSigner();
    const tools = createSiteMonitorTools(
        {
            listRuns: new ListRunsUseCase(access, query, testSettings),
            getRunOverview: new GetRunOverviewUseCase(access, query),
            searchChanges: new SearchChangesInPeriodUseCase(access, query, testSettings),
            getChangeCard: new GetChangeCardUseCase(access, query, signer, new Clk(), testSettings),
            listAddedPages: new ListAddedPagesUseCase(access, query),
            listRemovedPages: new ListRemovedPagesUseCase(access, query),
            getPageHistory: new GetPageHistoryUseCase(access, query, testSettings),
            getReliability: new GetReliabilityUseCase(access, query),
            runAnalyticsQuery: {} as RunAnalyticsQueryUseCase,
            portalUrl: options.portalUrl === undefined ? 'https://portal.test' : options.portalUrl,
            responseMaxChars: options.max ?? 12000,
        },
        AgentRunContext.create({ userId: 'user-ctx', threadId: 't-1' }),
    );
    return { access, query, tools };
}

type Tools = ReturnType<typeof setup>['tools'];

async function call(tools: Tools, name: keyof Tools, input: unknown): Promise<any> {
    const result = await (tools[name] as { invoke(i: unknown): Promise<unknown> }).invoke(input);
    return JSON.parse(typeof result === 'string' ? result : JSON.stringify(result));
}

const CALLS: [keyof Tools, unknown][] = [
    ['siteMonitorListDays', {}],
    ['siteMonitorDaySummary', { date: 'latest' }],
    ['siteMonitorSearchChanges', { from: '2026-11-01', to: '2026-11-30' }],
    ['siteMonitorGetCard', { date: '2026-11-30', cardId: 'card-1' }],
    ['siteMonitorPages', { date: '2026-11-30', kind: 'added' }],
    ['siteMonitorPageHistory', { page: '/media', from: '2026-11-01', to: '2026-11-30' }],
    ['siteMonitorReliability', { date: '2026-11-30' }],
];

describe('createSiteMonitorTools', () => {
    it('exposes eight tools with the documented names', () => {
        const { tools } = setup();
        expect(Object.values(tools).map((t) => t.name)).toEqual([...SITE_MONITOR_TOOL_NAMES]);
        expect(SITE_MONITOR_TOOL_NAMES).toHaveLength(8);
    });

    describe('access', () => {
        it.each(CALLS)('%s without the right returns only access_denied', async (name, input) => {
            const { access, tools } = setup();
            access.allowed = false;
            const out = await call(tools, name, input);
            expect(out).toEqual({ status: 'access_denied' });
        });

        it.each(CALLS)(
            '%s checks the right of the context user on each call',
            async (name, input) => {
                const { access, tools } = setup();
                await call(tools, name, input);
                await call(tools, name, input);
                expect(access.asked.length).toBeGreaterThanOrEqual(2);
                expect(new Set(access.asked)).toEqual(new Set(['user-ctx']));
            },
        );

        it('ignores a userId smuggled into the input', async () => {
            const { access, tools } = setup();
            const out = await call(tools, 'siteMonitorListDays', { userId: 'other' });
            expect(out.status).toBe('invalid_input');
            expect(access.asked).toEqual([]);
        });
    });

    describe('list_days and day_summary', () => {
        it('lists days with links', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorListDays', { limit: 2 });
            expect(out.items[0]).toMatchObject({
                date: '2026-11-30',
                link: 'https://portal.test/site-monitor/2026-11-30',
            });
        });

        it('omits links when the portal url is not set', async () => {
            const { tools } = setup({ portalUrl: null });
            const out = await call(tools, 'siteMonitorListDays', {});
            expect(JSON.stringify(out)).not.toContain('link');
        });

        it('returns the summary of the latest day', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorDaySummary', { date: 'latest' });
            expect(out).toMatchObject({ date: '2026-11-30', oldDate: '2026-11-28' });
        });

        it('returns report_not_found with the date', async () => {
            const { query, tools } = setup();
            query.run = null;
            const out = await call(tools, 'siteMonitorDaySummary', { date: '2026-11-29' });
            expect(out).toEqual({ status: 'report_not_found', date: '2026-11-29' });
        });
    });

    describe('search_changes', () => {
        it('returns items, nextCursor, aggregates limited to 20 sections and reportDays', async () => {
            const { query, tools } = setup();
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-30',
                q: 'цен',
            });
            expect(out.items).toHaveLength(1);
            expect(out.nextCursor).toBeNull();
            expect(out.aggregates.bySection).toHaveLength(20);
            expect(out.aggregates.bySectionTotal).toBe(25);
            expect(out.reportDays).toEqual(['2026-11-30', '2026-11-27']);
            const runs = query.calls.find((c) => c.method === 'listRuns');
            expect(runs?.args[0]).toEqual({ limit: 100, before: '2026-12-01' });
        });

        it('has no report days when no report exists in the period', async () => {
            const { query, tools } = setup();
            query.runs = [];
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.reportDays).toEqual([]);
        });

        it('maps a too long period to invalid_input', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-01-01',
                to: '2026-11-30',
            });
            expect(out.status).toBe('invalid_input');
            expect(out.message).toContain('92');
        });

        it('maps an unknown tag and a bad cursor to invalid_input', async () => {
            const { tools } = setup();
            const tag = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-02',
                tags: ['нет такой'],
            });
            expect(tag.status).toBe('invalid_input');
            const cursor = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-02',
                cursor: '!!!',
            });
            expect(cursor.status).toBe('invalid_input');
        });
    });

    describe('get_card', () => {
        it('returns a presented card with a link and no shots', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorGetCard', {
                date: '2026-11-30',
                cardId: 'card-1',
            });
            expect(out.title).toBe('Карточка');
            expect(out.link).toBe('https://portal.test/site-monitor/2026-11-30?card=card-1');
            expect(JSON.stringify(out)).not.toContain('shots');
            expect(JSON.stringify(out)).not.toContain('/site-monitor/shots/');
        });

        it('returns card_not_found', async () => {
            const { query, tools } = setup();
            query.detail = null;
            const out = await call(tools, 'siteMonitorGetCard', {
                date: '2026-11-30',
                cardId: 'x',
            });
            expect(out).toEqual({ status: 'card_not_found' });
        });

        it('returns the card without SITE_MONITOR_SHOT_URL_SECRET (empty secret signer)', async () => {
            const signer = new JwtShotUrlSigner({ secret: '', clock: new Clk() });
            const { tools } = setup({ signer });
            const out = await call(tools, 'siteMonitorGetCard', {
                date: '2026-11-30',
                cardId: 'card-1',
            });
            expect(out.title).toBe('Карточка');
        });

        it('fits a big answer into the limit with a truncation hint', async () => {
            const { tools } = setup({ max: 1500 });
            const raw = await (
                tools.siteMonitorPages as { invoke(i: unknown): Promise<string> }
            ).invoke({ date: '2026-11-30', kind: 'added', limit: 40 });
            expect(raw.length).toBeLessThanOrEqual(1500);
            const out = JSON.parse(raw);
            expect(out.truncated).toBe(true);
            expect(out.hint).toContain('сузьте период, раздел или текст');
        });
    });

    describe('pagination and limits', () => {
        it('search_changes: nextCursor points right after the last shown card', async () => {
            const { tools, query } = setup({ max: 3000 });
            query.searchCount = 50;
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-30',
                limit: 50,
            });
            expect(out.truncated).toBe(true);
            expect(out.items.length).toBeLessThan(50);
            expect(out.items.length).toBeGreaterThan(0);
            const last = query.calls.filter((c) => c.method === 'searchChangesInPeriod').at(-1);
            expect((last?.args[0] as { limit: number }).limit).toBe(out.items.length);
            const cursor = JSON.parse(
                Buffer.from(String(out.nextCursor), 'base64url').toString(),
            ) as { position: number };
            expect(cursor.position).toBe(out.items.length);
            expect(out).not.toHaveProperty('total');
        });

        it('list_days: nextBefore follows the last shown day', async () => {
            const { tools, query } = setup({ max: 1500 });
            query.runs = Array.from({ length: 60 }, (_v, i) =>
                runItem(`2026-10-${String(30 - (i % 30)).padStart(2, '0')}`),
            ).map((r, i) => ({ ...r, date: `2026-${i < 30 ? '10' : '09'}-${r.date.slice(8)}` }));
            const out = await call(tools, 'siteMonitorListDays', { limit: 60 });
            expect(out.truncated).toBe(true);
            expect(out.nextBefore).toBe(out.items[out.items.length - 1].date);
        });

        it('page_history: reportDays, unreliableDays and a flag for a full list', async () => {
            const { tools, query } = setup();
            query.runs = [
                { ...runItem('2026-11-30'), reliabilityIssues: 3 },
                runItem('2026-11-27'),
            ];
            const out = await call(tools, 'siteMonitorPageHistory', {
                page: '/media',
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.reportDays).toEqual(['2026-11-30', '2026-11-27']);
            expect(out.unreliableDays).toEqual(['2026-11-30']);
            expect(out.truncated).toBeUndefined();
            query.history = Array.from({ length: 100 }, (_v, i) => ({
                date: `2026-11-${String(30 - (i % 30)).padStart(2, '0')}`,
                event: 'added' as const,
            }));
            const exact = await call(tools, 'siteMonitorPageHistory', {
                page: '/media',
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(exact.truncated).toBeUndefined();
            expect(exact.total).toBeUndefined();
            query.historyTotal = 140;
            const full = await call(tools, 'siteMonitorPageHistory', {
                page: '/media',
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(full.truncated).toBe(true);
            expect(full.total).toBe(140);
            expect(full.limit).toBe(100);
            expect(full.hint).toContain('более ранние');
        });

        it('page_history: the earlier-events hint survives a cut by characters', async () => {
            const { tools, query } = setup({ max: 1500 });
            query.history = Array.from({ length: 100 }, (_v, i) => ({
                date: `2026-11-${String(30 - (i % 30)).padStart(2, '0')}`,
                event: 'changed' as const,
                summary: 'Поменяли цену на программу',
            }));
            query.historyTotal = 300;
            const out = await call(tools, 'siteMonitorPageHistory', {
                page: '/media',
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.items.length).toBeLessThan(100);
            expect(out.truncated).toBe(true);
            expect(out.total).toBe(300);
            expect(out.hint).toContain('более ранние');
        });

        it('get_card: a card with a huge block keeps the block, shortened and flagged', async () => {
            const { tools, query } = setup();
            const long = 'ж'.repeat(300);
            const lines = Array.from({ length: 12 }, () => long);
            const pairs = Array.from({ length: 20 }, (_v, i) => ({
                text: long,
                old: `/old/${String(i)}/${long}`,
                new: `/new/${String(i)}/${long}`,
            }));
            query.detail = cardDetail([
                block({
                    text: {
                        removedLines: lines,
                        addedLines: lines,
                        removedTotal: 12,
                        addedTotal: 12,
                    },
                    links: {
                        pairs,
                        removed: pairs.map((p) => ({ text: p.text, href: p.old })),
                        added: pairs.map((p) => ({ text: p.text, href: p.new })),
                    },
                }),
            ]);
            const raw = await (
                tools.siteMonitorGetCard as { invoke(i: unknown): Promise<string> }
            ).invoke({ date: '2026-11-30', cardId: 'card-1' });
            expect(raw.length).toBeLessThanOrEqual(12000);
            const out = JSON.parse(raw);
            expect(out.blocks).toHaveLength(1);
            expect(out.blocks[0].text.removedLines.length).toBeGreaterThan(0);
            expect(out.truncated).toBe(true);
        });

        it('get_card: 400 added lines come with lines, total and the truncation flag', async () => {
            const { tools, query } = setup();
            query.detail = cardDetail([
                block({
                    kind: 'added',
                    textLines: Array.from({ length: 400 }, (_v, i) => `строка ${String(i)}`),
                }),
            ]);
            const out = await call(tools, 'siteMonitorGetCard', {
                date: '2026-11-30',
                cardId: 'card-1',
            });
            expect(out.blocks[0].textLines).toHaveLength(12);
            expect(out.blocks[0].textLinesTotal).toBe(400);
            expect(out.truncated).toBe(true);
        });
    });

    describe('pages', () => {
        it('returns added pages up to limit with the total', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorPages', {
                date: '2026-11-30',
                kind: 'added',
                limit: 5,
            });
            expect(out.items).toHaveLength(5);
            expect(out.total).toBe(40);
            expect(out.sections).toEqual([{ section: '/p', count: 40 }]);
            expect(out.link).toBe('https://portal.test/site-monitor/2026-11-30?tab=added');
        });

        it('defaults to 30 items', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorPages', {
                date: '2026-11-30',
                kind: 'added',
            });
            expect(out.items).toHaveLength(30);
        });

        it('returns removed pages with reasons and passes the reason filter', async () => {
            const { query, tools } = setup();
            const out = await call(tools, 'siteMonitorPages', {
                date: '2026-11-30',
                kind: 'removed',
                reason: 'http_404',
            });
            expect(out.reasons).toEqual([{ reason: 'http_404', count: 1 }]);
            expect(out.total).toBe(1);
            expect(query.calls.find((c) => c.method === 'listRemovedPages')?.args[0]).toEqual({
                reason: 'http_404',
            });
        });

        it('rejects reason with kind=added', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorPages', {
                date: '2026-11-30',
                kind: 'added',
                reason: 'http_404',
            });
            expect(out.status).toBe('invalid_input');
        });
    });

    describe('sorting and truncation of sections and examples', () => {
        const sized = (n: number) =>
            Array.from({ length: n }, (_v, i) => ({
                section: `/s${String(i)}`,
                changedCards: i % 7,
                added: i,
                removed: 0,
            }));

        it('day_summary sorts 25 sections by size and flags the cut', async () => {
            const { tools, query } = setup();
            query.overviewSections = sized(25);
            const out = await call(tools, 'siteMonitorDaySummary', { date: '2026-11-30' });
            const sizes: number[] = out.sections.map(
                (x: any) => x.changedCards + x.added + x.removed,
            );
            expect(sizes).toEqual([...sizes].sort((a: number, b: number) => b - a));
            expect(out.sections[0].section).toBe('/s24');
            expect(out.sections).toHaveLength(20);
            expect(out.sectionsTotal).toBe(25);
            expect(out.truncated).toBe(true);
        });

        it('pages sorts 25 sections by count and flags the cut', async () => {
            const { tools, query } = setup();
            const sections = Array.from({ length: 25 }, (_v, i) => ({
                section: `/s${String(i)}`,
                count: i + 1,
            }));
            query.addedSections = sections;
            query.removedSections = sections;
            for (const kind of ['added', 'removed']) {
                const out = await call(tools, 'siteMonitorPages', { date: '2026-11-30', kind });
                expect(out.sections.map((x: any) => x.count)).toEqual(
                    Array.from({ length: 20 }, (_v, i) => 25 - i),
                );
                expect(out.sectionsTotal).toBe(25);
                expect(out.truncated).toBe(true);
            }
        });

        it('search_changes sorts 25 sections by cards and flags the cut', async () => {
            const { tools, query } = setup();
            query.bySection = Array.from({ length: 25 }, (_v, i) => ({
                section: `/s${String(i)}`,
                cards: i + 1,
            }));
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.aggregates.bySection.map((x: any) => x.cards)).toEqual(
                Array.from({ length: 20 }, (_v, i) => 25 - i),
            );
            expect(out.truncated).toBe(true);
        });

        it('search_changes does not flag a short list of sections', async () => {
            const { tools, query } = setup();
            query.bySection = query.bySection.slice(0, 3);
            const out = await call(tools, 'siteMonitorSearchChanges', {
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.truncated).toBeUndefined();
        });

        it('reliability flags a cut list of examples', async () => {
            const { tools, query } = setup();
            query.notDownloaded = Array.from({ length: 25 }, (_v, i) => ({
                url: `https://synergy.ru/p${String(i)}`,
                title: null,
                result: null,
                httpStatus: 500,
            }));
            const out = await call(tools, 'siteMonitorReliability', { date: '2026-11-30' });
            expect(out.notDownloaded).toHaveLength(20);
            expect(out.notDownloadedTotal).toBe(25);
            expect(out.truncated).toBe(true);
        });
    });

    describe('get_card with a large outside', () => {
        const invoke = async (tools: ReturnType<typeof setup>['tools']) => {
            const raw = await (
                tools.siteMonitorGetCard as { invoke(i: unknown): Promise<string> }
            ).invoke({ date: '2026-11-30', cardId: 'card-1' });
            return { raw, out: JSON.parse(raw) };
        };
        const textBlock = (key: string) =>
            block({
                key,
                kind: 'changed',
                text: {
                    removedLines: Array.from(
                        { length: 5 },
                        (_v, i) => `было ${key} ${String(i)} ${'я'.repeat(120)}`,
                    ),
                    addedLines: Array.from(
                        { length: 5 },
                        (_v, i) => `стало ${key} ${String(i)} ${'ю'.repeat(120)}`,
                    ),
                    removedTotal: 5,
                    addedTotal: 5,
                },
            });

        it('150 outside lines per side and 5 blocks of 5 lines fit and keep all blocks', async () => {
            const { tools, query } = setup();
            query.detail = {
                ...cardDetail(['a', 'b', 'c', 'd', 'e'].map(textBlock)),
                outside: {
                    removed_lines: Array.from(
                        { length: 150 },
                        (_v, i) => `внешняя ${String(i)} ${'я'.repeat(200)}`,
                    ),
                    added_lines: Array.from(
                        { length: 150 },
                        (_v, i) => `внешняя ${String(i)} ${'ю'.repeat(200)}`,
                    ),
                },
            };
            const { raw, out } = await invoke(tools);
            expect(raw.length).toBeLessThanOrEqual(12000);
            expect(out.blocks).toHaveLength(5);
            for (const shown of out.blocks) {
                expect(shown.text.removedLines).toHaveLength(5);
                expect(shown.text.addedLines).toHaveLength(5);
            }
            expect(out.outside.removed_lines.length).toBeLessThan(12);
            expect(out.outside.removed_linesTotal).toBe(150);
            expect(out.truncated).toBe(true);
        });

        it('a large outside shrinks alone: block lines stay full when the blocks alone fit', async () => {
            const { tools, query } = setup();
            const wide = (key: string) =>
                block({
                    key,
                    kind: 'changed',
                    text: {
                        removedLines: Array.from(
                            { length: 5 },
                            (_v, i) => `было ${key} ${String(i)} ${'я'.repeat(250)}`,
                        ),
                        addedLines: Array.from(
                            { length: 5 },
                            (_v, i) => `стало ${key} ${String(i)} ${'ю'.repeat(250)}`,
                        ),
                        removedTotal: 5,
                        addedTotal: 5,
                    },
                });
            query.detail = {
                ...cardDetail(['a', 'b', 'c'].map(wide)),
                outside: {
                    removed_lines: Array.from(
                        { length: 150 },
                        (_v, i) => `внешняя ${String(i)} ${'э'.repeat(280)}`,
                    ),
                    added_lines: Array.from(
                        { length: 150 },
                        (_v, i) => `внешняя ${String(i)} ${'э'.repeat(280)}`,
                    ),
                },
            };
            const { raw, out } = await invoke(tools);
            expect(raw.length).toBeLessThanOrEqual(12000);
            expect(out.blocks).toHaveLength(3);
            for (const shown of out.blocks) {
                expect(shown.text.removedLines).toHaveLength(5);
                expect(shown.text.addedLines).toHaveLength(5);
                for (const line of [...shown.text.removedLines, ...shown.text.addedLines]) {
                    expect(line).toMatch(/^(было|стало) [abc] \d [яю]{250}$/);
                }
            }
            expect(out.outside.removed_linesTotal).toBe(150);
        });

        it('400 outside units and one block fit and keep the block lines', async () => {
            const { tools, query } = setup();
            query.detail = {
                ...cardDetail([textBlock('a')]),
                outside: {
                    text_diff: {
                        units: Array.from({ length: 400 }, (_v, i) => ({
                            index: i,
                            before: 'я'.repeat(300),
                            after: 'ю'.repeat(300),
                        })),
                    },
                },
            };
            const { raw, out } = await invoke(tools);
            expect(raw.length).toBeLessThanOrEqual(12000);
            expect(out.blocks).toHaveLength(1);
            expect(out.blocks[0].text.removedLines).toHaveLength(5);
            expect(out.outside.text_diff.unitsTotal).toBe(400);
        });
    });

    describe('page_history', () => {
        it.each(['https://synergy.ru/media', 'synergy.ru/media', '/media'])(
            'accepts %s',
            async (page) => {
                const { query, tools } = setup();
                query.history = [{ date: '2026-11-27', event: 'added' }];
                const out = await call(tools, 'siteMonitorPageHistory', {
                    page,
                    from: '2026-11-01',
                    to: '2026-11-30',
                });
                expect(out.items).toHaveLength(1);
                expect(out.items[0].link).toBe(
                    'https://portal.test/site-monitor/2026-11-27?tab=added',
                );
                expect(query.calls.find((c) => c.method === 'pageHistory')?.args[0]).toMatchObject({
                    path: '/media',
                });
            },
        );

        it('rejects a foreign domain with invalid_input', async () => {
            const { query, tools } = setup();
            const out = await call(tools, 'siteMonitorPageHistory', {
                page: 'https://example.com/media',
                from: '2026-11-01',
                to: '2026-11-30',
            });
            expect(out.status).toBe('invalid_input');
            expect(query.calls.find((c) => c.method === 'pageHistory')).toBeUndefined();
        });
    });

    describe('reliability', () => {
        it('returns the reliability of the day with a link', async () => {
            const { tools } = setup();
            const out = await call(tools, 'siteMonitorReliability', { date: '2026-11-30' });
            expect(out.ignoredByRules).toBe(0);
            expect(out.link).toBe('https://portal.test/site-monitor/2026-11-30?tab=reliability');
        });
    });

    it('rethrows unknown errors', async () => {
        const { query, tools } = setup();
        query.listRuns = () => Promise.reject(new Error('db down'));
        await expect(call(tools, 'siteMonitorListDays', {})).rejects.toThrow('db down');
    });
});
