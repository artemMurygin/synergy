import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { millisColumn, toTimestampOrNull } from '../../../../database/postgres/sql-time';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { BlockKey } from '../../domain/block-key';
import { BlockShot, ShotSide, ShotUnavailableReason } from '../../domain/block-shot';
import { CardKey } from '../../domain/card-key';
import type { ChangeCard } from '../../domain/change-card';
import { MonitorRun, RUN_STATUSES } from '../../domain/monitor-run';
import type {
    SiteMonitorRunRepositoryPort,
    StaleRuns,
    StaleRunsCriteria,
} from '../../domain/ports/site-monitor-run-repository.port';
import { ReportDate } from '../../domain/report-date';
import type { RunDraft } from '../../domain/run-draft';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCHEMA_VERSION = 1;

const runRow = z.object({
    id: z.string(),
    run_date: z.string(),
    old_date: z.string().nullable(),
    status: z.enum(RUN_STATUSES),
    pages_checked: z.number(),
    added_count: z.number(),
    removed_count: z.number(),
    changed_pages_count: z.number(),
    cards_count: z.number(),
    not_downloaded_count: z.number(),
    doubtful_count: z.number(),
    shared_appeared: z.number(),
    shared_disappeared: z.number(),
    shared_pages_total: z.number(),
    ignored_by_rules: z.number(),
    created_at: z.number(),
    published_at: z.number().nullable(),
    shots_purged_at: z.number().nullable(),
});

const shotRow = z.object({
    card_key: z.string(),
    block_key: z.string(),
    side: z.string(),
    expected: z.boolean(),
    object_key: z.string().nullable(),
    size_bytes: z.number().nullable(),
    unavailable: z.string().nullable(),
});

const RUN_COLUMNS = sql.fragment`
    id, run_date::text AS run_date, old_date::text AS old_date, status, pages_checked,
    added_count, removed_count, changed_pages_count, cards_count, not_downloaded_count,
    doubtful_count, shared_appeared, shared_disappeared, shared_pages_total, ignored_by_rules,
    ${millisColumn('created_at')}, ${millisColumn('published_at')},
    ${millisColumn('shots_purged_at')}`;

const toDateOrNull = (value: number | null): Date | null =>
    value === null ? null : new Date(value);

const json = (value: unknown): string | null =>
    value === null || value === undefined ? null : JSON.stringify(value);

@Injectable()
export class SlonikSiteMonitorRunRepository implements SiteMonitorRunRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {}

    async createDraft(run: MonitorRun, draft: RunDraft): Promise<void> {
        await this.transactions.run(async () => {
            const db = this.transactions.executor();
            await db.query(sql.unsafe`
                INSERT INTO site_monitor_runs
                    (id, run_date, old_date, status, schema_version, pages_checked, added_count,
                     removed_count, changed_pages_count, cards_count, not_downloaded_count,
                     doubtful_count, shared_appeared, shared_disappeared, shared_pages_total,
                     ignored_by_rules, created_at, published_at, shots_purged_at)
                VALUES (${run.id}, ${run.date.value}, ${run.oldDate?.value ?? null}, ${run.status},
                        ${SCHEMA_VERSION}, ${run.header.pagesChecked}, ${run.header.added},
                        ${run.header.removed}, ${run.header.changedPages}, ${run.header.cards},
                        ${run.reliabilitySummary.notDownloaded}, ${run.reliabilitySummary.doubtful},
                        ${run.header.sharedFiltered.appeared},
                        ${run.header.sharedFiltered.disappeared},
                        ${run.header.sharedFiltered.pagesTotal}, ${run.header.ignoredByRules},
                        ${sql.timestamp(run.createdAt)}, ${toTimestampOrNull(run.publishedAt)},
                        ${toTimestampOrNull(run.shotsPurgedAt)})`);

            const cardIds = new Map<string, string>();
            const cards = draft.cards.map((card) => {
                const id = randomUUID();
                cardIds.set(card.key.value, id);
                return { id, card };
            });
            await this.insertCards(run.id, cards);
            await this.insertPages(cards);
            await this.insertBlocks(cards);
            await this.insertShots(run, cardIds);
            await this.insertAdded(run.id, draft);
            await this.insertRemoved(run.id, draft);
            await this.insertReliability(run.id, draft);
        });
    }

    private async insertCards(
        runId: string,
        cards: { id: string; card: ChangeCard }[],
    ): Promise<void> {
        if (cards.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_cards
                (id, run_id, card_key, position, tag_rank, title, first_url, section, pages_count,
                 tag, summary, summary_source, changes_count, meta, outside, search_text)
            SELECT t.id, ${runId}, t.card_key, t.position, t.tag_rank, t.title, t.first_url,
                   t.section, t.pages_count, t.tag, t.summary, t.summary_source, t.changes_count,
                   t.meta::jsonb, t.outside::jsonb, t.search_text
            FROM ${sql.unnest(
                cards.map(({ id, card }) => [
                    id,
                    card.key.value,
                    card.position,
                    card.tag.rank,
                    card.title,
                    card.pages[0]?.url ?? '',
                    card.section,
                    card.pages.length,
                    card.tag.value,
                    card.summary,
                    card.summarySource,
                    card.changesCount,
                    JSON.stringify(card.meta),
                    json(card.outside),
                    card.searchText,
                ]),
                [
                    'uuid',
                    'text',
                    'int4',
                    'int2',
                    'text',
                    'text',
                    'text',
                    'int4',
                    'text',
                    'text',
                    'text',
                    'int4',
                    'text',
                    'text',
                    'text',
                ],
            )} AS t (id, card_key, position, tag_rank, title, first_url, section, pages_count,
                     tag, summary, summary_source, changes_count, meta, outside, search_text)`);
    }

    private async insertPages(cards: { id: string; card: ChangeCard }[]): Promise<void> {
        const rows = cards.flatMap(({ id, card }) =>
            card.pages.map((page, position) => [id, position, page.url, page.path, page.title]),
        );
        if (rows.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_card_pages (card_id, position, url, path, title)
            SELECT * FROM ${sql.unnest(rows, ['uuid', 'int4', 'text', 'text', 'text'])}`);
    }

    private async insertBlocks(cards: { id: string; card: ChangeCard }[]): Promise<void> {
        const rows = cards.flatMap(({ id, card }) =>
            card.blocks.map((block, position) => [
                id,
                block.key.value,
                position,
                block.kind,
                block.title,
                block.heading,
                block.label,
                json(block.textDiff),
                block.lines,
                block.preview,
                json(block.textLines),
                json(block.links),
                json(block.images),
            ]),
        );
        if (rows.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_card_blocks
                (card_id, block_key, position, kind, title, heading, label, text_diff, lines, preview,
                 text_lines, links, images)
            SELECT t.card_id, t.block_key, t.position, t.kind, t.title, t.heading, t.label,
                   t.text_diff::jsonb, t.lines, t.preview, t.text_lines::jsonb, t.links::jsonb,
                   t.images::jsonb
            FROM ${sql.unnest(rows, [
                'uuid',
                'text',
                'int4',
                'text',
                'text',
                'text',
                'text',
                'text',
                'int4',
                'text',
                'text',
                'text',
                'text',
            ])} AS t (card_id, block_key, position, kind, title, heading, label, text_diff, lines,
                      preview, text_lines, links, images)`);
    }

    private async insertShots(run: MonitorRun, cardIds: Map<string, string>): Promise<void> {
        const rows = run.shots.flatMap((shot) => {
            const cardId = cardIds.get(shot.cardKey.value);
            return cardId === undefined
                ? []
                : [
                      [
                          cardId,
                          shot.blockKey.value,
                          shot.side,
                          shot.expected,
                          shot.objectKey,
                          shot.sizeBytes,
                          shot.unavailable,
                      ],
                  ];
        });
        if (rows.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_block_shots
                (card_id, block_key, side, expected, object_key, size_bytes, unavailable)
            SELECT * FROM ${sql.unnest(rows, [
                'uuid',
                'text',
                'text',
                'bool',
                'text',
                'int4',
                'text',
            ])}`);
    }

    private async insertAdded(runId: string, draft: RunDraft): Promise<void> {
        if (draft.pagesAdded.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_pages_added (run_id, url, path, title, section, lastmod, preview)
            SELECT ${runId}, t.* FROM ${sql.unnest(
                draft.pagesAdded.map((p) => [
                    p.url,
                    p.path,
                    p.title,
                    p.section,
                    p.lastmod,
                    p.preview,
                ]),
                ['text', 'text', 'text', 'text', 'text', 'text'],
            )} AS t (url, path, title, section, lastmod, preview)`);
    }

    private async insertRemoved(runId: string, draft: RunDraft): Promise<void> {
        if (draft.pagesRemoved.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_pages_removed (run_id, url, path, title, section, reason)
            SELECT ${runId}, t.* FROM ${sql.unnest(
                draft.pagesRemoved.map((p) => [p.url, p.path, p.title, p.section, p.reason]),
                ['text', 'text', 'text', 'text', 'text'],
            )} AS t (url, path, title, section, reason)`);
    }

    private async insertReliability(runId: string, draft: RunDraft): Promise<void> {
        if (draft.reliabilityPages.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_reliability_pages
                (run_id, kind, url, title, result, http_status, reasons)
            SELECT ${runId}, t.kind, t.url, t.title, t.result, t.http_status, t.reasons::jsonb
            FROM ${sql.unnest(
                draft.reliabilityPages.map((p) => [
                    p.kind,
                    p.url,
                    p.title,
                    p.result,
                    p.httpStatus,
                    JSON.stringify(p.reasons),
                ]),
                ['text', 'text', 'text', 'text', 'int4', 'text'],
            )} AS t (kind, url, title, result, http_status, reasons)`);
    }

    async findById(id: string, options?: { forUpdate?: boolean }): Promise<MonitorRun | null> {
        if (!UUID.test(id)) return null;
        const db = this.transactions.executor();
        const row =
            options?.forUpdate === true
                ? await db.maybeOne(sql.unsafe`
                    SELECT ${RUN_COLUMNS} FROM site_monitor_runs WHERE id = ${id} FOR UPDATE`)
                : await db.maybeOne(sql.unsafe`
                    SELECT ${RUN_COLUMNS} FROM site_monitor_runs WHERE id = ${id}`);
        return row === null ? null : this.toRun(row);
    }

    async findPublishedByDate(date: ReportDate): Promise<MonitorRun | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${RUN_COLUMNS} FROM site_monitor_runs
            WHERE run_date = ${date.value} AND status = 'published'`);
        return row === null ? null : this.toRun(row);
    }

    private async toRun(raw: unknown): Promise<MonitorRun> {
        const row = runRow.parse(raw);
        const shotRows = await this.transactions.executor().any(sql.unsafe`
            SELECT c.card_key, s.block_key, s.side, s.expected, s.object_key, s.size_bytes,
                   s.unavailable
            FROM site_monitor_block_shots s
            JOIN site_monitor_cards c ON c.id = s.card_id
            WHERE c.run_id = ${row.id}
            ORDER BY c.position, s.block_key, s.side`);
        const shots = shotRows.map((raw) => {
            const shot = shotRow.parse(raw);
            return BlockShot.restore({
                cardKey: CardKey.parse(shot.card_key),
                blockKey: BlockKey.parse(shot.block_key),
                side: ShotSide.parse(shot.side),
                expected: shot.expected,
                objectKey: shot.object_key,
                sizeBytes: shot.size_bytes,
                unavailable:
                    shot.unavailable === null
                        ? null
                        : ShotUnavailableReason.parse(shot.unavailable),
            });
        });
        return MonitorRun.restore({
            id: row.id,
            date: ReportDate.parse(row.run_date),
            oldDate: row.old_date === null ? null : ReportDate.parse(row.old_date),
            status: row.status,
            header: {
                pagesChecked: row.pages_checked,
                added: row.added_count,
                removed: row.removed_count,
                changedPages: row.changed_pages_count,
                cards: row.cards_count,
                sharedFiltered: {
                    appeared: row.shared_appeared,
                    disappeared: row.shared_disappeared,
                    pagesTotal: row.shared_pages_total,
                },
                ignoredByRules: row.ignored_by_rules,
            },
            reliabilitySummary: {
                notDownloaded: row.not_downloaded_count,
                doubtful: row.doubtful_count,
            },
            createdAt: new Date(row.created_at),
            publishedAt: toDateOrNull(row.published_at),
            shotsPurgedAt: toDateOrNull(row.shots_purged_at),
            shots,
        });
    }

    async recordShot(shot: {
        runId: string;
        cardKey: string;
        blockKey: string;
        side: string;
        objectKey: string;
        sizeBytes: number;
    }): Promise<{ previousObjectKey: string | null } | null> {
        if (!UUID.test(shot.runId)) return null;
        // Эта проверка дублирует инвариант `MonitorRun.acceptShot` и нужна как защита от гонки:
        // FOR SHARE на строке прогона — publish (FOR UPDATE) дожидается записи снимка, а запись
        // после публикации видит status <> 'uploading' и ничего не меняет. Объект снимка уже лежит
        // под уникальным ключом попытки, поэтому переключение object_key — единственное изменение.
        const rows = await this.transactions.executor().any(sql.unsafe`
            WITH run AS (
                SELECT id FROM site_monitor_runs
                WHERE id = ${shot.runId} AND status = 'uploading'
                FOR SHARE
            ), target AS (
                SELECT s.card_id, s.block_key, s.side, s.object_key AS previous_object_key
                FROM site_monitor_block_shots s
                JOIN site_monitor_cards c ON c.id = s.card_id
                JOIN run ON c.run_id = run.id
                WHERE c.card_key = ${shot.cardKey} AND s.block_key = ${shot.blockKey}
                  AND s.side = ${shot.side} AND s.expected
                FOR UPDATE OF s
            )
            UPDATE site_monitor_block_shots AS s SET
                object_key = ${shot.objectKey}, size_bytes = ${shot.sizeBytes}, unavailable = NULL
            FROM target t
            WHERE s.card_id = t.card_id AND s.block_key = t.block_key AND s.side = t.side
            RETURNING t.previous_object_key`);
        if (rows.length === 0) return null;
        const previous = (rows[0] as { previous_object_key: string | null }).previous_object_key;
        return { previousObjectKey: previous };
    }

    async save(run: MonitorRun): Promise<void> {
        await this.transactions.run(async () => {
            const db = this.transactions.executor();
            await db.query(sql.unsafe`
                UPDATE site_monitor_runs SET
                    status = ${run.status},
                    published_at = ${toTimestampOrNull(run.publishedAt)},
                    shots_purged_at = ${toTimestampOrNull(run.shotsPurgedAt)}
                WHERE id = ${run.id}`);
            if (run.shots.length === 0) return;
            await db.query(sql.unsafe`
                UPDATE site_monitor_block_shots AS s SET
                    object_key = t.object_key, size_bytes = t.size_bytes, unavailable = t.unavailable
                FROM ${sql.unnest(
                    run.shots.map((shot) => [
                        shot.cardKey.value,
                        shot.blockKey.value,
                        shot.side,
                        shot.objectKey,
                        shot.sizeBytes,
                        shot.unavailable,
                    ]),
                    ['text', 'text', 'text', 'text', 'int4', 'text'],
                )} AS t (card_key, block_key, side, object_key, size_bytes, unavailable),
                site_monitor_cards c
                WHERE c.run_id = ${run.id} AND c.card_key = t.card_key
                  AND s.card_id = c.id AND s.block_key = t.block_key AND s.side = t.side`);
        });
    }

    async deleteRun(id: string): Promise<void> {
        if (!UUID.test(id)) return;
        await this.transactions.executor().query(sql.unsafe`
            DELETE FROM site_monitor_runs WHERE id = ${id}`);
    }

    async findStale(criteria: StaleRunsCriteria): Promise<StaleRuns> {
        const db = this.transactions.executor();
        const ids = async (query: ReturnType<typeof sql.unsafe>): Promise<string[]> =>
            (await db.anyFirst(query)).map(String);
        return {
            drafts: await ids(sql.unsafe`
                SELECT id FROM site_monitor_runs
                WHERE status = 'uploading' AND created_at < ${sql.timestamp(criteria.uploadingBefore)}
                ORDER BY created_at, id`),
            superseded: await ids(sql.unsafe`
                SELECT id FROM site_monitor_runs WHERE status = 'superseded' ORDER BY created_at, id`),
            expiredShots: await ids(sql.unsafe`
                SELECT id FROM site_monitor_runs
                WHERE status = 'published' AND shots_purged_at IS NULL
                  AND run_date < ${criteria.publishedShotsBefore.value}
                ORDER BY run_date, id`),
        };
    }
}
