import { Injectable } from '@nestjs/common';
import { sql, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { millis } from '../../../portal/infrastructure/sql-helpers';
import { SiteMonitorReportQueryPort } from '../../application/ports/site-monitor-report-query.port';
import type {
    AddedPageFilter,
    AddedPagesView,
    BlockView,
    CardDetailView,
    CardFilter,
    CardListItemView,
    CardListView,
    PageHistoryItemView,
    PageHistoryView,
    PeriodCardItemView,
    PeriodCursor,
    PeriodSearchView,
    DescriptionShares,
    PublishedRunView,
    PublishedShotView,
    ReliabilityView,
    RemovedPageFilter,
    RemovedPagesView,
    ReportDateString,
    RunListView,
    RunOverviewView,
    SectionOverviewView,
    ShotView,
} from '../../application/views/site-monitor-report.views';
import { SHOT_UNAVAILABLE_REASONS, type ShotSide } from '../../domain/block-shot';
import { CHANGE_TAGS } from '../../domain/change-tag';
import { LinkPairs } from '../../domain/link-pairs';
import { SitePath } from '../../domain/site-path';

const DATE_FORMAT = 'YYYY-MM-DD';
const PUBLISHED = sql.fragment`r.status = 'published'`;
const SUBSTANTIVE_RANK = 0;

const SUMMARY_SOURCES = ['model', 'template', 'none'] as const;
const REMOVED_REASONS = [
    'removed_from_sitemap',
    'http_404',
    'http_410',
    'absent_in_new_snapshot',
] as const;

const runRow = z.object({
    id: z.string(),
    run_date: z.string(),
    old_date: z.string().nullable(),
    pages_checked: z.number(),
    published_at: z.number(),
});

const runListRow = runRow.extend({
    added_count: z.number(),
    removed_count: z.number(),
    changed_pages_count: z.number(),
    cards_count: z.number(),
    reliability_issues: z.number(),
});

const overviewRow = runRow.extend({
    added_count: z.number(),
    removed_count: z.number(),
    changed_pages_count: z.number(),
    cards_count: z.number(),
    reliability_issues: z.number(),
});

const cardRow = z.object({
    id: z.string(),
    card_key: z.string(),
    title: z.string(),
    first_url: z.string(),
    pages_count: z.number(),
    section: z.string(),
    tag: z.enum(CHANGE_TAGS),
    summary: z.string().nullable(),
    summary_source: z.enum(SUMMARY_SOURCES),
    changes_count: z.number(),
    shots_count: z.number(),
});

const periodCardRow = cardRow.extend({
    run_date: z.string(),
    tag_rank: z.number(),
    position: z.number(),
});

const historyRow = z.object({
    run_date: z.string(),
    event: z.enum(['changed', 'added', 'removed']),
    card_key: z.string().nullable(),
    tag: z.string().nullable(),
    summary: z.string().nullable(),
    reason: z.string().nullable(),
});

const countRow = z.object({ key: z.string(), count: z.number() });

const textDiff = z.object({
    removed_lines: z.unknown().optional(),
    added_lines: z.unknown().optional(),
    removed_total: z.number().optional(),
    added_total: z.number().optional(),
});

const linkItem = z.object({ text: z.string(), href: z.string() });
const links = z.object({
    removed: z.array(linkItem).default([]),
    added: z.array(linkItem).default([]),
});

const reasonItem = z.object({ code: z.string(), text: z.string() });

/** Экранирует `\`, `%` и `_` для `LIKE ... ESCAPE '\'`. */
function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function containsPattern(value: string): string {
    return `%${escapeLike(value)}%`;
}

/** `column` = раздел или лежит глубже по границе сегмента; корень не ограничивает. */
function sectionCondition(column: FragmentSqlToken, section: string | undefined): FragmentSqlToken {
    if (section === undefined) return sql.fragment`TRUE`;
    const path = SitePath.from(section).value;
    if (path === '/') return sql.fragment`TRUE`;
    return sql.fragment`(${column} = ${path} OR ${column} LIKE ${`${escapeLike(path)}/%`} ESCAPE '\\')`;
}

function and(conditions: FragmentSqlToken[]): FragmentSqlToken {
    return sql.fragment`${sql.join(conditions, sql.fragment` AND `)}`;
}

function shares(rows: readonly { key: string; count: number }[]): DescriptionShares {
    const result: DescriptionShares = { model: 0, template: 0, none: 0 };
    for (const row of rows) {
        if (row.key === 'model' || row.key === 'template' || row.key === 'none') {
            result[row.key] = row.count;
        }
    }
    return result;
}

function toListItem(row: z.infer<typeof cardRow>): CardListItemView {
    return {
        id: row.card_key,
        title: row.title,
        url: row.first_url,
        pagesCount: row.pages_count,
        section: row.section,
        tag: row.tag,
        summary: row.summary,
        summarySource: row.summary_source,
        changesCount: row.changes_count,
        shotsCount: row.shots_count,
    };
}

function toShotView(row: { object_key: string | null; unavailable: string | null }): ShotView {
    if (row.object_key !== null) return { status: 'available' };
    const reason = SHOT_UNAVAILABLE_REASONS.find((candidate) => candidate === row.unavailable);
    return { status: 'unavailable', reason: reason ?? 'not_uploaded' };
}

@Injectable()
export class SlonikSiteMonitorReportQuery extends SiteMonitorReportQueryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async listRuns(input: {
        limit: number;
        before: ReportDateString | null;
    }): Promise<RunListView> {
        const before =
            input.before === null
                ? sql.fragment`TRUE`
                : sql.fragment`r.run_date < ${input.before}::date`;
        const rows = await this.transactions.executor().any(sql.type(runListRow)`
            SELECT r.id, to_char(r.run_date, ${DATE_FORMAT}) AS run_date,
                   to_char(r.old_date, ${DATE_FORMAT}) AS old_date,
                   r.pages_checked, r.added_count, r.removed_count, r.changed_pages_count,
                   r.cards_count,
                   (r.not_downloaded_count + r.doubtful_count)::int AS reliability_issues,
                   ${millis('r.published_at', 'published_at')}
            FROM site_monitor_runs r
            WHERE ${PUBLISHED} AND ${before}
            ORDER BY r.run_date DESC
            LIMIT ${input.limit + 1}`);
        const page = rows.slice(0, input.limit);
        const last = page.at(-1);
        return {
            items: page.map((row) => ({
                date: row.run_date,
                oldDate: row.old_date,
                pagesChecked: row.pages_checked,
                added: row.added_count,
                removed: row.removed_count,
                changed: row.changed_pages_count,
                cards: row.cards_count,
                reliabilityIssues: row.reliability_issues,
                publishedAt: new Date(row.published_at),
            })),
            nextBefore: rows.length > input.limit && last !== undefined ? last.run_date : null,
        };
    }

    async findPublishedRun(date: string): Promise<PublishedRunView | null> {
        const where =
            date === 'latest' ? sql.fragment`TRUE` : sql.fragment`r.run_date = ${date}::date`;
        const row = await this.transactions.executor().maybeOne(sql.type(runRow)`
            SELECT r.id, to_char(r.run_date, ${DATE_FORMAT}) AS run_date,
                   to_char(r.old_date, ${DATE_FORMAT}) AS old_date,
                   r.pages_checked, ${millis('r.published_at', 'published_at')}
            FROM site_monitor_runs r
            WHERE ${PUBLISHED} AND ${where}
            ORDER BY r.run_date DESC
            LIMIT 1`);
        return row === null ? null : this.toRun(row);
    }

    async overview(runId: string): Promise<RunOverviewView | null> {
        const executor = this.transactions.executor();
        const row = await executor.maybeOne(sql.type(overviewRow)`
            SELECT r.id, to_char(r.run_date, ${DATE_FORMAT}) AS run_date,
                   to_char(r.old_date, ${DATE_FORMAT}) AS old_date,
                   r.pages_checked, r.added_count, r.removed_count, r.changed_pages_count,
                   r.cards_count,
                   (r.not_downloaded_count + r.doubtful_count)::int AS reliability_issues,
                   ${millis('r.published_at', 'published_at')}
            FROM site_monitor_runs r
            WHERE ${PUBLISHED} AND r.id = ${runId}`);
        if (row === null) return null;

        const tagRows = await executor.any(sql.type(countRow)`
            SELECT tag AS key, count(*)::int AS count
            FROM site_monitor_cards WHERE run_id = ${runId} GROUP BY tag`);
        const sourceRows = await this.descriptionRows(runId);
        const sectionRows = await executor.any(
            sql.type(
                z.object({
                    section: z.string(),
                    changed_cards: z.number(),
                    added: z.number(),
                    removed: z.number(),
                }),
            )`
            SELECT section, sum(changed_cards)::int AS changed_cards,
                   sum(added)::int AS added, sum(removed)::int AS removed
            FROM (
                SELECT section, count(*) AS changed_cards, 0 AS added, 0 AS removed
                FROM site_monitor_cards WHERE run_id = ${runId} GROUP BY section
                UNION ALL
                SELECT section, 0, count(*), 0
                FROM site_monitor_pages_added WHERE run_id = ${runId} GROUP BY section
                UNION ALL
                SELECT section, 0, 0, count(*)
                FROM site_monitor_pages_removed WHERE run_id = ${runId} GROUP BY section
            ) parts
            GROUP BY section
            ORDER BY section COLLATE "C"`,
        );
        const sections: SectionOverviewView[] = sectionRows.map((section) => ({
            section: section.section,
            changedCards: section.changed_cards,
            added: section.added,
            removed: section.removed,
        }));
        const tagCounts = new Map(tagRows.map((tag) => [tag.key, tag.count]));
        return {
            ...this.toRun(row),
            tabs: {
                changed: { pages: row.changed_pages_count, cards: row.cards_count },
                added: row.added_count,
                removed: row.removed_count,
                reliability: row.reliability_issues,
            },
            tags: CHANGE_TAGS.map((tag) => ({ tag, cards: tagCounts.get(tag) ?? 0 })),
            sections,
            descriptions: shares(sourceRows),
        };
    }

    async listCards(
        runId: string,
        filter: CardFilter,
        page: { page: number; pageSize: number },
    ): Promise<CardListView> {
        const executor = this.transactions.executor();
        const published = sql.fragment`EXISTS (
            SELECT 1 FROM site_monitor_runs r WHERE r.id = c.run_id AND ${PUBLISHED})`;
        const conditions: FragmentSqlToken[] = [sql.fragment`c.run_id = ${runId}`, published];
        if (filter.tags !== undefined) {
            conditions.push(sql.fragment`c.tag = ANY(${sql.array([...filter.tags], 'text')})`);
        }
        if (filter.substantive === true) {
            conditions.push(sql.fragment`c.tag_rank = ${SUBSTANTIVE_RANK}`);
        }
        if (filter.section !== undefined) {
            const match = sectionCondition(sql.fragment`p.path`, filter.section);
            conditions.push(sql.fragment`EXISTS (
                SELECT 1 FROM site_monitor_card_pages p WHERE p.card_id = c.id AND ${match})`);
        }
        if (filter.q !== undefined) {
            conditions.push(
                sql.fragment`c.search_text ILIKE ${containsPattern(filter.q)} ESCAPE '\\'`,
            );
        }
        const where = and(conditions);
        const total = await executor.oneFirst(
            sql.type(z.object({ count: z.number() }))`
                SELECT count(*)::int AS count FROM site_monitor_cards c WHERE ${where}`,
        );
        const totalAll = await executor.oneFirst(
            sql.type(z.object({ count: z.number() }))`
                SELECT count(*)::int AS count FROM site_monitor_cards c
                WHERE c.run_id = ${runId} AND ${published}`,
        );
        const rows = await executor.any(sql.type(cardRow)`
            ${this.selectCard()}
            WHERE ${where}
            ORDER BY c.tag_rank, c.position, c.card_key
            LIMIT ${page.pageSize} OFFSET ${(page.page - 1) * page.pageSize}`);
        return { items: rows.map(toListItem), total, totalAll };
    }

    async searchChangesInPeriod(input: {
        from: ReportDateString;
        to: ReportDateString;
        filter: CardFilter;
        limit: number;
        cursor: PeriodCursor | null;
    }): Promise<PeriodSearchView> {
        const executor = this.transactions.executor();
        const filter = input.filter;
        const conditions: FragmentSqlToken[] = [
            PUBLISHED,
            sql.fragment`r.run_date BETWEEN ${input.from}::date AND ${input.to}::date`,
        ];
        if (filter.tags !== undefined) {
            conditions.push(sql.fragment`c.tag = ANY(${sql.array([...filter.tags], 'text')})`);
        }
        if (filter.substantive === true) {
            conditions.push(sql.fragment`c.tag_rank = ${SUBSTANTIVE_RANK}`);
        }
        if (filter.section !== undefined) {
            const match = sectionCondition(sql.fragment`p.path`, filter.section);
            conditions.push(sql.fragment`EXISTS (
                SELECT 1 FROM site_monitor_card_pages p WHERE p.card_id = c.id AND ${match})`);
        }
        if (filter.q !== undefined) {
            conditions.push(
                sql.fragment`c.search_text ILIKE ${containsPattern(filter.q)} ESCAPE '\\'`,
            );
        }
        const where = and(conditions);
        const cursor = input.cursor;
        const afterCursor =
            cursor === null
                ? sql.fragment`TRUE`
                : sql.fragment`(r.run_date < ${cursor.date}::date OR (r.run_date = ${cursor.date}::date
                    AND (c.tag_rank, c.position, c.card_key) >
                        (${cursor.tagRank}, ${cursor.position}, ${cursor.cardKey})))`;

        const rows = await executor.any(sql.type(periodCardRow)`
            SELECT c.id, c.card_key, c.title, c.first_url, c.pages_count, c.section, c.tag,
                   c.summary, c.summary_source, c.changes_count, c.tag_rank, c.position,
                   to_char(r.run_date, ${DATE_FORMAT}) AS run_date,
                   (SELECT count(*)::int FROM site_monitor_block_shots s
                    WHERE s.card_id = c.id AND s.object_key IS NOT NULL) AS shots_count
            FROM site_monitor_cards c
            JOIN site_monitor_runs r ON r.id = c.run_id
            WHERE ${where} AND ${afterCursor}
            ORDER BY r.run_date DESC, c.tag_rank, c.position, c.card_key
            LIMIT ${input.limit + 1}`);
        const page = rows.slice(0, input.limit);
        const last = page.at(-1);

        const byDate = await executor.any(
            sql.type(z.object({ key: z.string(), count: z.number() }))`
                SELECT to_char(r.run_date, ${DATE_FORMAT}) AS key, count(*)::int AS count
                FROM site_monitor_cards c JOIN site_monitor_runs r ON r.id = c.run_id
                WHERE ${where} GROUP BY r.run_date ORDER BY r.run_date DESC`,
        );
        const byTag = await executor.any(sql.type(countRow)`
            SELECT c.tag AS key, count(*)::int AS count
            FROM site_monitor_cards c JOIN site_monitor_runs r ON r.id = c.run_id
            WHERE ${where} GROUP BY c.tag`);
        const bySection = await executor.any(sql.type(countRow)`
            SELECT c.section AS key, count(*)::int AS count
            FROM site_monitor_cards c JOIN site_monitor_runs r ON r.id = c.run_id
            WHERE ${where} GROUP BY c.section
            ORDER BY count(*) DESC, c.section COLLATE "C"`);
        const tagCounts = new Map(byTag.map((tag) => [tag.key, tag.count]));

        return {
            items: page.map((row): PeriodCardItemView => ({
                ...toListItem(row),
                date: row.run_date,
            })),
            next:
                rows.length > input.limit && last !== undefined
                    ? {
                          date: last.run_date,
                          tagRank: last.tag_rank,
                          position: last.position,
                          cardKey: last.card_key,
                      }
                    : null,
            aggregates: {
                byDate: byDate.map((row) => ({ date: row.key, cards: row.count })),
                byTag: CHANGE_TAGS.map((tag) => ({ tag, cards: tagCounts.get(tag) ?? 0 })),
                bySection: bySection.map((row) => ({ section: row.key, cards: row.count })),
            },
        };
    }

    async pageHistory(input: {
        path: string;
        from: ReportDateString;
        to: ReportDateString;
        limit: number;
    }): Promise<PageHistoryView> {
        const range = sql.fragment`r.run_date BETWEEN ${input.from}::date AND ${input.to}::date`;
        const events = sql.fragment`
            SELECT run_date, event, card_key, tag, summary, reason
            FROM (
                SELECT r.run_date, 'changed' AS event, 0 AS event_rank, c.card_key,
                       c.tag, c.summary, NULL::text AS reason
                FROM site_monitor_card_pages p
                JOIN site_monitor_cards c ON c.id = p.card_id
                JOIN site_monitor_runs r ON r.id = c.run_id
                WHERE p.path = ${input.path} AND ${PUBLISHED} AND ${range}
                UNION ALL
                SELECT r.run_date, 'added', 1, NULL, NULL, NULL, NULL
                FROM site_monitor_pages_added a
                JOIN site_monitor_runs r ON r.id = a.run_id
                WHERE a.path = ${input.path} AND ${PUBLISHED} AND ${range}
                UNION ALL
                SELECT r.run_date, 'removed', 2, NULL, NULL, NULL, x.reason
                FROM site_monitor_pages_removed x
                JOIN site_monitor_runs r ON r.id = x.run_id
                WHERE x.path = ${input.path} AND ${PUBLISHED} AND ${range}
            ) events`;
        const executor = this.transactions.executor();
        const rows = await executor.any(sql.type(historyRow)`
            ${events}
            ORDER BY run_date DESC, event_rank, card_key
            LIMIT ${input.limit}`);
        const counted = await executor.one(sql.type(z.object({ total: z.number() }))`
            SELECT count(*)::int AS total FROM (${events}) history_events`);
        const items = rows.map((row): PageHistoryItemView => {
            const date = row.run_date;
            if (row.event === 'added') return { date, event: 'added' };
            if (row.event === 'removed') {
                return { date, event: 'removed', reason: row.reason ?? undefined };
            }
            return {
                date,
                event: 'changed',
                cardKey: row.card_key ?? undefined,
                tag: CHANGE_TAGS.find((tag) => tag === row.tag),
                summary: row.summary,
            };
        });
        return { items, total: counted.total };
    }

    async getCard(runId: string, cardKey: string): Promise<CardDetailView | null> {
        const executor = this.transactions.executor();
        const row = await executor.maybeOne(sql.type(cardRow)`
            ${this.selectCard()}
            JOIN site_monitor_runs r ON r.id = c.run_id AND ${PUBLISHED}
            WHERE c.run_id = ${runId} AND c.card_key = ${cardKey}`);
        if (row === null) return null;

        const pages = await executor.any(
            sql.type(z.object({ url: z.string(), title: z.string() }))`
                SELECT url, title FROM site_monitor_card_pages
                WHERE card_id = ${row.id} ORDER BY position`,
        );
        const extra = await executor.one(
            sql.type(z.object({ meta: z.unknown(), outside: z.unknown() }))`
                SELECT meta, outside FROM site_monitor_cards WHERE id = ${row.id}`,
        );
        const blockRows = await executor.any(
            sql.type(
                z.object({
                    block_key: z.string(),
                    kind: z.enum(['changed', 'added', 'removed']),
                    title: z.string(),
                    heading: z.string().nullable(),
                    label: z.string().nullable(),
                    text_diff: z.unknown(),
                    lines: z.number().nullable(),
                    preview: z.string().nullable(),
                    text_lines: z.unknown(),
                    links: z.unknown(),
                    images: z.unknown(),
                }),
            )`
            SELECT block_key, kind, title, heading, label, text_diff, lines, preview, text_lines,
                   links, images
            FROM site_monitor_card_blocks WHERE card_id = ${row.id} ORDER BY position`,
        );
        const shotRows = await executor.any(
            sql.type(
                z.object({
                    block_key: z.string(),
                    side: z.enum(['old', 'new']),
                    object_key: z.string().nullable(),
                    unavailable: z.string().nullable(),
                }),
            )`
            SELECT block_key, side, object_key, unavailable
            FROM site_monitor_block_shots WHERE card_id = ${row.id}`,
        );
        const shotOf = (blockKey: string, side: 'old' | 'new'): ShotView | null => {
            const shot = shotRows.find((s) => s.block_key === blockKey && s.side === side);
            return shot === undefined ? null : toShotView(shot);
        };

        const blocks: BlockView[] = blockRows.map((block) => {
            const diff = textDiff.safeParse(block.text_diff);
            const parsedLinks = links.safeParse(block.links);
            return {
                key: block.block_key,
                kind: block.kind,
                title: block.title,
                heading: block.heading,
                label: block.label,
                text:
                    block.text_diff === null || !diff.success
                        ? null
                        : {
                              removedLines: diff.data.removed_lines ?? [],
                              addedLines: diff.data.added_lines ?? [],
                              removedTotal: diff.data.removed_total ?? 0,
                              addedTotal: diff.data.added_total ?? 0,
                          },
                lines: block.lines,
                preview: block.preview,
                textLines: block.text_lines ?? null,
                links:
                    block.links === null || !parsedLinks.success
                        ? null
                        : LinkPairs.from(parsedLinks.data),
                images: block.images ?? null,
                shots: { old: shotOf(block.block_key, 'old'), new: shotOf(block.block_key, 'new') },
            };
        });

        return {
            ...toListItem(row),
            rowId: row.id,
            pages: [...pages],
            meta: z
                .array(
                    z.object({
                        field: z.string(),
                        old: z.string().nullable(),
                        new: z.string().nullable(),
                    }),
                )
                .catch([])
                .parse(extra.meta),
            blocks,
            outside: extra.outside ?? null,
        };
    }

    async listAddedPages(runId: string, filter: AddedPageFilter): Promise<AddedPagesView> {
        const executor = this.transactions.executor();
        const conditions = this.pageConditions(runId, filter, 'a');
        const items = await executor.any(
            sql.type(
                z.object({
                    url: z.string(),
                    title: z.string().nullable(),
                    section: z.string(),
                    lastmod: z.string().nullable(),
                    preview: z.string().nullable(),
                }),
            )`
            SELECT a.url, a.title, a.section, a.lastmod, a.preview
            FROM site_monitor_pages_added a
            WHERE ${and(conditions)}
            ORDER BY a.section COLLATE "C", a.url COLLATE "C"`,
        );
        const sections = await executor.any(
            sql.type(z.object({ section: z.string(), count: z.number() }))`
                SELECT a.section, count(*)::int AS count
                FROM site_monitor_pages_added a
                WHERE ${and(this.pageConditions(runId, {}, 'a'))}
                GROUP BY a.section ORDER BY a.section COLLATE "C"`,
        );
        return { items: [...items], sections: [...sections] };
    }

    async listRemovedPages(runId: string, filter: RemovedPageFilter): Promise<RemovedPagesView> {
        const executor = this.transactions.executor();
        const conditions = this.pageConditions(runId, filter, 'a');
        if (filter.reason !== undefined) conditions.push(sql.fragment`a.reason = ${filter.reason}`);
        const items = await executor.any(
            sql.type(
                z.object({
                    url: z.string(),
                    title: z.string().nullable(),
                    section: z.string(),
                    reason: z.enum(REMOVED_REASONS),
                }),
            )`
            SELECT a.url, a.title, a.section, a.reason
            FROM site_monitor_pages_removed a
            WHERE ${and(conditions)}
            ORDER BY a.section COLLATE "C", a.url COLLATE "C"`,
        );
        const whole = and(this.pageConditions(runId, {}, 'a'));
        const sections = await executor.any(
            sql.type(z.object({ section: z.string(), count: z.number() }))`
                SELECT a.section, count(*)::int AS count
                FROM site_monitor_pages_removed a WHERE ${whole}
                GROUP BY a.section ORDER BY a.section COLLATE "C"`,
        );
        const reasons = await executor.any(
            sql.type(z.object({ reason: z.enum(REMOVED_REASONS), count: z.number() }))`
                SELECT a.reason, count(*)::int AS count
                FROM site_monitor_pages_removed a WHERE ${whole}
                GROUP BY a.reason ORDER BY a.reason COLLATE "C"`,
        );
        return { items: [...items], sections: [...sections], reasons: [...reasons] };
    }

    async findPublishedShot(
        cardRowId: string,
        blockKey: string,
        side: ShotSide,
    ): Promise<PublishedShotView | null> {
        const row = await this.transactions.executor().maybeOne(
            sql.type(z.object({ object_key: z.string().nullable() }))`
                SELECT s.object_key
                FROM site_monitor_block_shots s
                JOIN site_monitor_cards c ON c.id = s.card_id
                JOIN site_monitor_runs r ON r.id = c.run_id AND ${PUBLISHED}
                WHERE s.card_id = ${cardRowId} AND s.block_key = ${blockKey}
                  AND s.side = ${side}`,
        );
        return row === null ? null : { objectKey: row.object_key };
    }

    async reliability(runId: string): Promise<ReliabilityView | null> {
        const executor = this.transactions.executor();
        const run = await executor.maybeOne(
            sql.type(
                z.object({
                    shared_appeared: z.number(),
                    shared_disappeared: z.number(),
                    shared_pages_total: z.number(),
                    ignored_by_rules: z.number(),
                }),
            )`
            SELECT r.shared_appeared, r.shared_disappeared, r.shared_pages_total, r.ignored_by_rules
            FROM site_monitor_runs r WHERE ${PUBLISHED} AND r.id = ${runId}`,
        );
        if (run === null) return null;
        const pages = await executor.any(
            sql.type(
                z.object({
                    kind: z.enum(['not_downloaded', 'doubtful']),
                    url: z.string(),
                    title: z.string().nullable(),
                    result: z.string().nullable(),
                    http_status: z.number().nullable(),
                    reasons: z.unknown(),
                }),
            )`
            SELECT kind, url, title, result, http_status, reasons
            FROM site_monitor_reliability_pages WHERE run_id = ${runId}
            ORDER BY url COLLATE "C"`,
        );
        return {
            notDownloaded: pages
                .filter((page) => page.kind === 'not_downloaded')
                .map((page) => ({
                    url: page.url,
                    title: page.title,
                    result: page.result,
                    httpStatus: page.http_status,
                })),
            doubtful: pages
                .filter((page) => page.kind === 'doubtful')
                .map((page) => ({
                    url: page.url,
                    title: page.title,
                    reasons: z.array(reasonItem).catch([]).parse(page.reasons),
                })),
            sharedFiltered: {
                appeared: run.shared_appeared,
                disappeared: run.shared_disappeared,
                pagesTotal: run.shared_pages_total,
            },
            ignoredByRules: run.ignored_by_rules,
            descriptions: shares(await this.descriptionRows(runId)),
        };
    }

    private selectCard(): FragmentSqlToken {
        return sql.fragment`
            SELECT c.id, c.card_key, c.title, c.first_url, c.pages_count, c.section, c.tag,
                   c.summary, c.summary_source, c.changes_count,
                   (SELECT count(*)::int FROM site_monitor_block_shots s
                    WHERE s.card_id = c.id AND s.object_key IS NOT NULL) AS shots_count
            FROM site_monitor_cards c`;
    }

    /** Условия страниц дня: прогон опубликован, плюс section / q (по названию и адресу). */
    private pageConditions(
        runId: string,
        filter: AddedPageFilter,
        alias: string,
    ): FragmentSqlToken[] {
        const conditions: FragmentSqlToken[] = [
            sql.fragment`${sql.identifier([alias, 'run_id'])} = ${runId}`,
            sql.fragment`EXISTS (
                SELECT 1 FROM site_monitor_runs r
                WHERE r.id = ${sql.identifier([alias, 'run_id'])} AND ${PUBLISHED})`,
        ];
        if (filter.section !== undefined) {
            conditions.push(
                sectionCondition(sql.fragment`${sql.identifier([alias, 'path'])}`, filter.section),
            );
        }
        if (filter.q !== undefined) {
            const pattern = containsPattern(filter.q);
            conditions.push(
                sql.fragment`(${sql.identifier([alias, 'title'])} ILIKE ${pattern} ESCAPE '\\'
                    OR ${sql.identifier([alias, 'url'])} ILIKE ${pattern} ESCAPE '\\')`,
            );
        }
        return conditions;
    }

    private descriptionRows(runId: string): Promise<readonly { key: string; count: number }[]> {
        return this.transactions.executor().any(sql.type(countRow)`
            SELECT summary_source AS key, count(*)::int AS count
            FROM site_monitor_cards WHERE run_id = ${runId} GROUP BY summary_source`);
    }

    private toRun(row: z.infer<typeof runRow>): PublishedRunView {
        return {
            runId: row.id,
            date: row.run_date,
            oldDate: row.old_date,
            pagesChecked: row.pages_checked,
            publishedAt: new Date(row.published_at),
        };
    }
}
