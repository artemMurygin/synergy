import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    sql,
    type CommonQueryMethods,
    type FragmentSqlToken,
    type ListSqlToken,
    type ValueExpression,
} from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import {
    CallRepositoryPort,
    type CallFilter,
    type CallReferenceNames,
    type CallStats,
    type PendingCallDetail,
} from '../../domain/ports/call-repository.port';
import { Call } from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallSummary } from '../../domain/entities/call-summary.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import type { CallTranscript } from '../../domain/entities/call-transcript.entity';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';
import { replaceTranscriptLines } from './slonik-call-transcript.repository';

const PROBLEMATIC_SCORE_RATIO_THRESHOLD = 0.5;
const DEFAULT_FIND_BY_FILTER_LIMIT = 200;
const MAX_FIND_BY_FILTER_LIMIT = 500;
const NUMERIC_ID = /^\d+$/;

/** SQL twin of `CallDetailVersion.key`: `{rescored_at ?? scored_at ?? 'none'}:{is_transcription}`. */
const CURRENT_DETAIL_VERSION_KEY = sql.fragment`(
    COALESCE(
        to_char(COALESCE(rescored_at, scored_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'none'
    ) || ':' || COALESCE(is_transcription, false)::text
)`;

const jsonObject = z.record(z.string(), z.unknown());

const callRow = z.object({
    call_id: z.bigint(),
    project_id: z.string(),
    manager: z.string().nullable(),
    manager_external_id: z.string().nullable(),
    client: z.string().nullable(),
    call_type: z.string().nullable(),
    connection_title: z.string().nullable(),
    space_id: z.string().nullable(),
    call_created_at: z.number().nullable(),
    call_completed_at: z.number().nullable(),
    scored_at: z.number().nullable(),
    rescored_at: z.number().nullable(),
    duration_seconds: z.number().nullable(),
    mark: z.string().nullable(),
    total_score: z.number().nullable(),
    max_score: z.number().nullable(),
    file_id: z.string().nullable(),
    file_name: z.string().nullable(),
    file_extension: z.string().nullable(),
    file_size_kb: z.number().nullable(),
    file_is_deleted: z.boolean().nullable(),
    manager_speech_speed: z.number().nullable(),
    manager_speech_part: z.number().nullable(),
    client_speech_speed: z.number().nullable(),
    client_speech_part: z.number().nullable(),
    emotions: z.unknown(),
    is_transcription: z.boolean().nullable(),
    is_scored: z.boolean().nullable(),
    transcription_failed_attempts: z.number().nullable(),
    field1: z.string().nullable(),
    field2: z.string().nullable(),
    field3: z.string().nullable(),
    field4: z.string().nullable(),
    field5: z.string().nullable(),
    field6: z.string().nullable(),
    field_ai: z.string().nullable(),
    additional_fields: jsonObject.nullable(),
    call_metadata: jsonObject.nullable(),
    detail_synced_at: z.number().nullable(),
    detail_version: z.string().nullable(),
});

const metricScoreRow = z.object({
    call_id: z.bigint(),
    metric_id: z.string(),
    metric_group_id: z.string().nullable(),
    score_value: z.number(),
    max_score: z.number(),
    is_sum_score: z.boolean(),
    reason: z.string().nullable(),
    recommendations: z.string().nullable(),
    is_exception: z.boolean(),
    citations: z.array(z.number()),
    edited_by: z.string().nullable(),
    edited_at: z.number().nullable(),
});

const groupScoreRow = z.object({
    call_id: z.bigint(),
    group_id: z.string(),
    score_sum: z.number(),
    score_sum_max: z.number(),
});

const tagRow = z.object({
    call_id: z.bigint(),
    tag_id: z.string(),
    tag_value_id: z.string(),
});

const summaryRow = z.object({
    call_id: z.bigint(),
    summary_type_id: z.string(),
    summary_text: z.string(),
});

const statsRow = z.object({
    count: z.number(),
    average_score: z.number().nullable(),
    problematic_count: z.number(),
});

const countRow = z.object({ count: z.number() });

const detailVersionRow = z.object({
    call_id: z.bigint(),
    scored_at: z.number().nullable(),
    rescored_at: z.number().nullable(),
    is_transcription: z.boolean().nullable(),
    detail_synced_at: z.number().nullable(),
    detail_version: z.string().nullable(),
});

const idTextRow = z.object({ id: z.string(), text: z.string() });
const tagValueNameRow = z.object({
    id: z.string(),
    text: z.string(),
    description: z.string().nullable(),
});

const CALL_COLUMNS = sql.fragment`
    c.call_id, c.project_id, c.manager, c.manager_external_id, c.client, c.call_type,
    c.connection_title, c.space_id::text AS space_id, c.call_created_at, c.call_completed_at,
    c.scored_at, c.rescored_at, c.duration_seconds, c.mark, c.total_score, c.max_score,
    c.file_id::text AS file_id, c.file_name, c.file_extension, c.file_size_kb, c.file_is_deleted,
    c.manager_speech_speed::float8 AS manager_speech_speed,
    c.manager_speech_part::float8 AS manager_speech_part,
    c.client_speech_speed::float8 AS client_speech_speed,
    c.client_speech_part::float8 AS client_speech_part,
    c.emotions, c.is_transcription, c.is_scored, c.transcription_failed_attempts,
    c.field1, c.field2, c.field3, c.field4, c.field5, c.field6, c.field_ai,
    c.additional_fields, c.call_metadata, c.detail_synced_at, c.detail_version`;

function toTimestamp(value: Date | null): string | null {
    return value === null ? null : value.toISOString();
}

function toNullableDate(value: number | null): Date | null {
    return value === null ? null : new Date(value);
}

function toJson(value: unknown): string | null {
    return value === null || value === undefined ? null : JSON.stringify(value);
}

function toNullableNumber(value: string | null): number | null {
    return value === null ? null : Number(value);
}

function valuesList(rows: readonly (readonly ValueExpression[])[]): ListSqlToken {
    return sql.join(
        rows.map((row) => sql.fragment`(${sql.join(row, sql.fragment`, `)})`),
        sql.fragment`, `,
    );
}

function unique<T>(items: readonly T[]): T[] {
    return [...new Set(items)];
}

/** Rebuilds a stored version: exact when it matches the card columns, otherwise by its key. */
function restoreDetailVersion(row: z.infer<typeof detailVersionRow>): CallDetailVersion | null {
    if (row.detail_synced_at === null || row.detail_version === null) return null;
    const fromColumns = new CallDetailVersion({
        scoredAt: toNullableDate(row.scored_at),
        rescoredAt: toNullableDate(row.rescored_at),
        isTranscription: row.is_transcription ?? false,
    });
    if (fromColumns.key === row.detail_version) return fromColumns;
    const separator = row.detail_version.lastIndexOf(':');
    const moment = row.detail_version.slice(0, separator);
    return new CallDetailVersion({
        scoredAt: null,
        rescoredAt: moment === 'none' ? null : new Date(moment),
        isTranscription: row.detail_version.slice(separator + 1) === 'true',
    });
}

function toCall(
    row: z.infer<typeof callRow>,
    metricScores: readonly CallMetricScore[],
    groupScores: readonly CallGroupScore[],
    tags: readonly CallTag[],
    summaries: readonly CallSummary[],
): Call {
    const detailSyncedAt = toNullableDate(row.detail_synced_at);
    const call = Call.create({
        callId: new CallId(Number(row.call_id)),
        projectId: row.project_id,
        manager: row.manager,
        managerExternalId: row.manager_external_id,
        client: row.client,
        callType: row.call_type,
        connectionTitle: row.connection_title,
        spaceId: toNullableNumber(row.space_id),
        callCreatedAt: toNullableDate(row.call_created_at),
        callCompletedAt: toNullableDate(row.call_completed_at),
        scoredAt: toNullableDate(row.scored_at),
        rescoredAt: toNullableDate(row.rescored_at),
        durationSeconds: row.duration_seconds,
        mark: row.mark,
        totalScore: row.total_score,
        maxScore: row.max_score,
        file: new CallFileInfo({
            fileId: toNullableNumber(row.file_id),
            name: row.file_name,
            extension: row.file_extension,
            sizeKb: row.file_size_kb,
            durationSeconds: row.duration_seconds,
            isDeleted: row.file_is_deleted ?? false,
        }),
        speech: new CallSpeechStats({
            managerSpeed: row.manager_speech_speed,
            managerPart: row.manager_speech_part,
            clientSpeed: row.client_speech_speed,
            clientPart: row.client_speech_part,
        }),
        emotions: row.emotions ?? null,
        isTranscription: row.is_transcription ?? false,
        isScored: row.is_scored ?? false,
        transcriptionFailedAttempts: row.transcription_failed_attempts ?? 0,
        customFields: new CallCustomFields({
            field1: row.field1,
            field2: row.field2,
            field3: row.field3,
            field4: row.field4,
            field5: row.field5,
            field6: row.field6,
            fieldAi: row.field_ai,
            additionalFields: row.additional_fields,
            callMetadata: row.call_metadata,
        }),
        detailSyncedAt,
        detailVersion:
            detailSyncedAt === null
                ? null
                : restoreDetailVersion({
                      call_id: row.call_id,
                      scored_at: row.scored_at,
                      rescored_at: row.rescored_at,
                      is_transcription: row.is_transcription,
                      detail_synced_at: row.detail_synced_at,
                      detail_version: row.detail_version,
                  }),
    });
    call.replaceChildren(metricScores, groupScores, tags, summaries);
    return call;
}

function toMetricScore(row: z.infer<typeof metricScoreRow>): CallMetricScore {
    return new CallMetricScore({
        callId: Number(row.call_id),
        metricId: row.metric_id,
        metricGroupId: row.metric_group_id,
        scoreValue: row.score_value,
        maxScore: row.max_score,
        isSumScore: row.is_sum_score,
        reason: row.reason,
        recommendations: row.recommendations,
        isException: row.is_exception,
        citations: row.citations,
        editedBy: row.edited_by,
        editedAt: toNullableDate(row.edited_at),
    });
}

function groupByCall<TRow extends { call_id: bigint }, TItem>(
    rows: readonly unknown[],
    parse: (raw: unknown) => TRow,
    map: (row: TRow) => TItem,
): Map<bigint, TItem[]> {
    const result = new Map<bigint, TItem[]>();
    for (const raw of rows) {
        const row = parse(raw);
        const list = result.get(row.call_id) ?? [];
        list.push(map(row));
        result.set(row.call_id, list);
    }
    return result;
}

function buildWhere(filter: CallFilter): FragmentSqlToken {
    const conditions: FragmentSqlToken[] = [];

    if (filter.callId !== undefined) {
        conditions.push(sql.fragment`c.call_id = ${filter.callId.value}`);
    }
    if (filter.projectId !== undefined) {
        conditions.push(sql.fragment`c.project_id = ${filter.projectId}`);
    }
    if (filter.manager !== undefined) {
        conditions.push(sql.fragment`c.manager = ${filter.manager}`);
    }
    if (filter.callDateFrom !== undefined) {
        conditions.push(sql.fragment`c.call_created_at >= ${filter.callDateFrom.toISOString()}`);
    }
    if (filter.callDateTo !== undefined) {
        conditions.push(sql.fragment`c.call_created_at < ${filter.callDateTo.toISOString()}`);
    }
    if (filter.totalScoreMin !== undefined) {
        conditions.push(sql.fragment`c.total_score >= ${filter.totalScoreMin}`);
    }
    if (filter.totalScoreMax !== undefined) {
        conditions.push(sql.fragment`c.total_score <= ${filter.totalScoreMax}`);
    }
    if (filter.tagId !== undefined) {
        // Ids are numeric in VocalAI; a non-numeric id can match nothing.
        conditions.push(
            NUMERIC_ID.test(filter.tagId)
                ? sql.fragment`EXISTS (
                    SELECT 1
                    FROM vocal_ai_call_tags ct
                    JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id
                    WHERE ct.call_id = c.call_id AND tv.tag_id = ${filter.tagId}::bigint
                )`
                : sql.fragment`FALSE`,
        );
    }
    if (filter.metricId !== undefined) {
        conditions.push(
            NUMERIC_ID.test(filter.metricId)
                ? sql.fragment`EXISTS (
                    SELECT 1 FROM vocal_ai_call_metric_scores m
                    WHERE m.call_id = c.call_id AND m.metric_id = ${filter.metricId}::bigint
                )`
                : sql.fragment`FALSE`,
        );
    }

    if (conditions.length === 0) return sql.fragment`TRUE`;
    return conditions.reduce((left, right) => sql.fragment`${left} AND ${right}`);
}

@Injectable()
export class CallRepository extends CallRepositoryPort {
    constructor(
        private readonly transactions: TransactionRunnerPort,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(CallRepository.name);
    }

    /** Each call is saved in its own transaction, so a failure on one does not roll back the rest. */
    async saveFromList(calls: readonly Call[]): Promise<readonly CallId[]> {
        const failedCallIds: CallId[] = [];
        for (const call of calls) {
            try {
                await this.transactions.run(async () => {
                    await this.writeCard(this.transactions.executor(), call);
                });
            } catch (error: unknown) {
                failedCallIds.push(call.callId);
                this.logger.error(
                    { err: error, callId: call.callId.value },
                    'Vocal AI call save failed, will retry on the next sync cycle',
                );
            }
        }
        return failedCallIds;
    }

    async saveDetail(call: Call, transcript: CallTranscript): Promise<void> {
        const callId = call.callId.value;
        const syncedAt = call.detailSyncedAt ?? new Date();
        const version = call.detailVersion ?? call.currentDetailVersion;
        await this.transactions.run(async () => {
            const executor = this.transactions.executor();
            await ensureProject(executor, call.projectId);
            await this.ensureGroups(
                executor,
                call,
                call.groupScores.map((score) => score.groupId),
            );
            await this.writeCard(executor, call);

            await executor.query(
                sql.unsafe`DELETE FROM vocal_ai_call_group_scores WHERE call_id = ${callId}`,
            );
            if (call.groupScores.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_call_group_scores
                        (call_id, group_id, score_sum, score_sum_max)
                    VALUES ${valuesList(
                        call.groupScores.map((score) => [
                            callId,
                            score.groupId,
                            score.scoreSum,
                            score.scoreSumMax,
                        ]),
                    )}`);
            }

            await replaceTranscriptLines(executor, transcript);

            await executor.query(sql.unsafe`
                UPDATE vocal_ai_calls
                SET detail_synced_at = ${syncedAt.toISOString()}, detail_version = ${version.key},
                    updated_at = now()
                WHERE call_id = ${callId}`);
        });
    }

    async markDetailSynced(callId: CallId, at: Date, version: CallDetailVersion): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            UPDATE vocal_ai_calls
            SET detail_synced_at = ${at.toISOString()}, detail_version = ${version.key},
                updated_at = now()
            WHERE call_id = ${callId.value}`);
    }

    async findDetailVersions(
        callIds: readonly number[],
    ): Promise<Map<number, CallDetailVersion | null>> {
        const result = new Map<number, CallDetailVersion | null>();
        if (callIds.length === 0) return result;
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT call_id, scored_at, rescored_at, is_transcription, detail_synced_at,
                   detail_version
            FROM vocal_ai_calls
            WHERE call_id = ANY(${sql.array([...callIds], 'int8')})`);
        for (const raw of rows) {
            const row = detailVersionRow.parse(raw);
            result.set(Number(row.call_id), restoreDetailVersion(row));
        }
        return result;
    }

    async findPendingDetail(
        projectId: string,
        limit: number,
    ): Promise<readonly PendingCallDetail[]> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT call_id, scored_at, rescored_at, is_transcription, detail_synced_at,
                   detail_version
            FROM vocal_ai_calls
            WHERE project_id = ${projectId}
                AND (detail_synced_at IS NULL
                     OR detail_version IS DISTINCT FROM ${CURRENT_DETAIL_VERSION_KEY})
            ORDER BY call_id
            LIMIT ${limit}`);
        return rows.map((raw) => {
            const row = detailVersionRow.parse(raw);
            return {
                callId: Number(row.call_id),
                version: new CallDetailVersion({
                    scoredAt: toNullableDate(row.scored_at),
                    rescoredAt: toNullableDate(row.rescored_at),
                    isTranscription: row.is_transcription ?? false,
                }),
            };
        });
    }

    async findByFilter(filter: CallFilter): Promise<Call[]> {
        const executor = this.transactions.executor();
        const where = buildWhere(filter);
        const limit = Math.min(
            filter.limit ?? DEFAULT_FIND_BY_FILTER_LIMIT,
            MAX_FIND_BY_FILTER_LIMIT,
        );
        const offset = filter.offset ?? 0;
        const rows = await executor.any(sql.unsafe`
            SELECT ${CALL_COLUMNS}
            FROM vocal_ai_calls c
            WHERE ${where}
            ORDER BY c.call_id
            LIMIT ${limit}
            OFFSET ${offset}`);
        const parsedRows = rows.map((row) => callRow.parse(row));
        const callIds = parsedRows.map((row) => Number(row.call_id));
        const [metricScores, groupScores, tags, summaries] = await Promise.all([
            this.loadMetricScores(callIds),
            this.loadGroupScores(callIds),
            this.loadTags(callIds),
            this.loadSummaries(callIds),
        ]);
        return parsedRows.map((row) =>
            toCall(
                row,
                metricScores.get(row.call_id) ?? [],
                groupScores.get(row.call_id) ?? [],
                tags.get(row.call_id) ?? [],
                summaries.get(row.call_id) ?? [],
            ),
        );
    }

    async countByFilter(filter: CallFilter): Promise<number> {
        const executor = this.transactions.executor();
        const where = buildWhere(filter);
        const row = await executor.one(sql.unsafe`
            SELECT count(*)::int AS count
            FROM vocal_ai_calls c
            WHERE ${where}`);
        return countRow.parse(row).count;
    }

    async aggregateStats(filter: CallFilter): Promise<CallStats> {
        const executor = this.transactions.executor();
        const where = buildWhere(filter);
        const row = await executor.one(sql.unsafe`
            SELECT
                count(*)::int AS count,
                avg(c.total_score)::float8 AS average_score,
                count(*) FILTER (
                    WHERE c.total_score IS NOT NULL AND c.max_score IS NOT NULL
                        AND c.max_score > 0
                        AND (c.total_score / c.max_score) < ${PROBLEMATIC_SCORE_RATIO_THRESHOLD}
                )::int AS problematic_count
            FROM vocal_ai_calls c
            WHERE ${where}`);
        const parsed = statsRow.parse(row);
        return {
            callCount: parsed.count,
            averageScore: parsed.average_score,
            problematicShare: parsed.count === 0 ? 0 : parsed.problematic_count / parsed.count,
        };
    }

    async findReferenceNames(callId: CallId): Promise<CallReferenceNames> {
        const executor = this.transactions.executor();
        const id = callId.value;
        const [metrics, groups, tags, tagValues, summaryTypes] = await Promise.all([
            executor.any(sql.unsafe`
                SELECT m.metric_id::text AS id, m.title AS text
                FROM vocal_ai_call_metric_scores s
                JOIN vocal_ai_metrics m ON m.metric_id = s.metric_id
                WHERE s.call_id = ${id}`),
            executor.any(sql.unsafe`
                SELECT g.group_id::text AS id, g.name AS text
                FROM vocal_ai_metric_groups g
                WHERE g.group_id IN (
                    SELECT group_id FROM vocal_ai_call_group_scores WHERE call_id = ${id}
                    UNION
                    SELECT metric_group_id FROM vocal_ai_call_metric_scores
                    WHERE call_id = ${id} AND metric_group_id IS NOT NULL
                )`),
            executor.any(sql.unsafe`
                SELECT DISTINCT t.tag_id::text AS id, t.title AS text
                FROM vocal_ai_call_tags ct
                JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id
                JOIN vocal_ai_tags t ON t.tag_id = tv.tag_id
                WHERE ct.call_id = ${id}`),
            executor.any(sql.unsafe`
                SELECT tv.tag_value_id::text AS id, tv.value AS text, tv.description
                FROM vocal_ai_call_tags ct
                JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id
                WHERE ct.call_id = ${id}`),
            executor.any(sql.unsafe`
                SELECT st.summary_type_id::text AS id, st.title AS text
                FROM vocal_ai_call_summaries cs
                JOIN vocal_ai_summary_types st ON st.summary_type_id = cs.summary_type_id
                WHERE cs.call_id = ${id}`),
        ]);
        const toMap = (rows: readonly unknown[]): Map<string, string> =>
            new Map(
                rows.map((raw) => {
                    const row = idTextRow.parse(raw);
                    return [row.id, row.text];
                }),
            );
        return {
            metricTitles: toMap(metrics),
            groupNames: toMap(groups),
            tagTitles: toMap(tags),
            tagValues: new Map(
                tagValues.map((raw) => {
                    const row = tagValueNameRow.parse(raw);
                    return [row.id, { value: row.text, description: row.description }];
                }),
            ),
            summaryTitles: toMap(summaryTypes),
        };
    }

    /**
     * Writes the card and replaces metric scores, tags and summaries inside the caller's
     * transaction. Never touches the transcript, group scores or `detail_*` columns.
     */
    private async writeCard(executor: CommonQueryMethods, call: Call): Promise<void> {
        const callId = call.callId.value;

        await ensureProject(executor, call.projectId);
        await this.ensureReferences(executor, call);
        await this.upsertCard(executor, call);

        await executor.query(
            sql.unsafe`DELETE FROM vocal_ai_call_metric_scores WHERE call_id = ${callId}`,
        );
        await executor.query(sql.unsafe`DELETE FROM vocal_ai_call_tags WHERE call_id = ${callId}`);
        await executor.query(
            sql.unsafe`DELETE FROM vocal_ai_call_summaries WHERE call_id = ${callId}`,
        );

        if (call.metricScores.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_call_metric_scores
                    (call_id, metric_id, metric_group_id, score_value, max_score, is_sum_score,
                     reason, recommendations, is_exception, citations, edited_by, edited_at)
                VALUES ${valuesList(
                    call.metricScores.map((score) => [
                        callId,
                        score.metricId,
                        score.metricGroupId,
                        score.scoreValue,
                        score.maxScore,
                        score.isSumScore,
                        score.reason,
                        score.recommendations,
                        score.isException,
                        sql.array([...score.citations], 'int8'),
                        score.editedBy,
                        toTimestamp(score.editedAt),
                    ]),
                )}`);
        }
        if (call.tags.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_call_tags (call_id, tag_value_id)
                VALUES ${valuesList(call.tags.map((tag) => [callId, tag.tagValueId]))}`);
        }
        if (call.summaries.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_call_summaries (call_id, summary_type_id, summary_text)
                VALUES ${valuesList(
                    call.summaries.map((summary) => [
                        callId,
                        summary.summaryTypeId,
                        summary.summaryText,
                    ]),
                )}`);
        }
    }

    /**
     * Ensures reference rows referenced by the call. Existing rows are not overwritten, except a
     * placeholder title (equal to the id) is replaced by a real title from the call data.
     */
    private async ensureReferences(executor: CommonQueryMethods, call: Call): Promise<void> {
        const hints = call.referenceHints;
        await this.ensureGroups(
            executor,
            call,
            call.metricScores.flatMap((score) =>
                score.metricGroupId === null ? [] : [score.metricGroupId],
            ),
        );

        if (call.metricScores.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_metrics
                    (metric_id, project_id, group_id, title, max_score, is_sum_score)
                VALUES ${valuesList(
                    call.metricScores.map((score) => [
                        score.metricId,
                        call.projectId,
                        score.metricGroupId,
                        hints.metricTitles.get(score.metricId) ?? score.metricId,
                        score.maxScore,
                        score.isSumScore,
                    ]),
                )}
                ON CONFLICT (metric_id) DO UPDATE SET title = EXCLUDED.title
                WHERE vocal_ai_metrics.title = vocal_ai_metrics.metric_id::text
                    AND EXCLUDED.title <> EXCLUDED.metric_id::text`);
        }

        if (call.tags.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_tags (tag_id, project_id, title)
                VALUES ${valuesList(
                    unique(call.tags.map((tag) => tag.tagId)).map((tagId) => [
                        tagId,
                        call.projectId,
                        hints.tagTitles.get(tagId) ?? tagId,
                    ]),
                )}
                ON CONFLICT (tag_id) DO UPDATE SET title = EXCLUDED.title
                WHERE vocal_ai_tags.title = vocal_ai_tags.tag_id::text
                    AND EXCLUDED.title <> EXCLUDED.tag_id::text`);
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_tag_values (tag_value_id, tag_id, value)
                VALUES ${valuesList(
                    call.tags.map((tag) => [
                        tag.tagValueId,
                        tag.tagId,
                        hints.tagValueTexts.get(tag.tagValueId) ?? tag.tagValueId,
                    ]),
                )}
                ON CONFLICT (tag_value_id) DO UPDATE SET value = EXCLUDED.value
                WHERE vocal_ai_tag_values.value = vocal_ai_tag_values.tag_value_id::text
                    AND EXCLUDED.value <> EXCLUDED.tag_value_id::text`);
        }

        if (call.summaries.length > 0) {
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_summary_types (summary_type_id, title)
                VALUES ${valuesList(
                    call.summaries.map((summary) => [
                        summary.summaryTypeId,
                        hints.summaryTitles.get(summary.summaryTypeId) ?? summary.summaryTypeId,
                    ]),
                )}
                ON CONFLICT (summary_type_id) DO UPDATE SET title = EXCLUDED.title
                WHERE vocal_ai_summary_types.title = vocal_ai_summary_types.summary_type_id::text
                    AND EXCLUDED.title <> EXCLUDED.summary_type_id::text`);
        }
    }

    private async ensureGroups(
        executor: CommonQueryMethods,
        call: Call,
        groupIds: readonly string[],
    ): Promise<void> {
        const ids = unique(groupIds);
        if (ids.length === 0) return;
        await executor.query(sql.unsafe`
            INSERT INTO vocal_ai_metric_groups (group_id, project_id, name)
            VALUES ${valuesList(
                ids.map((groupId) => [
                    groupId,
                    call.projectId,
                    call.referenceHints.groupNames.get(groupId) ?? groupId,
                ]),
            )}
            ON CONFLICT (group_id) DO UPDATE SET name = EXCLUDED.name
            WHERE vocal_ai_metric_groups.name = vocal_ai_metric_groups.group_id::text
                AND EXCLUDED.name <> EXCLUDED.group_id::text`);
    }

    private async upsertCard(executor: CommonQueryMethods, call: Call): Promise<void> {
        const fields = call.customFields;
        await executor.query(sql.unsafe`
            INSERT INTO vocal_ai_calls
                (call_id, project_id, manager, manager_external_id, client, call_type,
                 connection_title, space_id, call_created_at, call_completed_at, scored_at,
                 rescored_at, duration_seconds, mark, total_score, max_score, file_id, file_name,
                 file_extension, file_size_kb, file_is_deleted, manager_speech_speed,
                 manager_speech_part, client_speech_speed, client_speech_part, emotions,
                 is_transcription, is_scored, transcription_failed_attempts, field1, field2,
                 field3, field4, field5, field6, field_ai, additional_fields, call_metadata,
                 updated_at)
            VALUES (
                ${call.callId.value}, ${call.projectId}, ${call.manager},
                ${call.managerExternalId}, ${call.client}, ${call.callType},
                ${call.connectionTitle}, ${call.spaceId}, ${toTimestamp(call.callCreatedAt)},
                ${toTimestamp(call.callCompletedAt)}, ${toTimestamp(call.scoredAt)},
                ${toTimestamp(call.rescoredAt)}, ${call.durationSeconds}, ${call.mark},
                ${call.totalScore}, ${call.maxScore}, ${call.file.fileId}, ${call.file.name},
                ${call.file.extension}, ${call.file.sizeKb}, ${call.file.isDeleted},
                ${call.speech.managerSpeed}, ${call.speech.managerPart}, ${call.speech.clientSpeed},
                ${call.speech.clientPart}, ${toJson(call.emotions)}::jsonb,
                ${call.isTranscription}, ${call.isScored}, ${call.transcriptionFailedAttempts},
                ${fields.field1}, ${fields.field2}, ${fields.field3}, ${fields.field4},
                ${fields.field5}, ${fields.field6}, ${fields.fieldAi},
                ${toJson(fields.additionalFields)}::jsonb, ${toJson(fields.callMetadata)}::jsonb,
                now()
            )
            ON CONFLICT (call_id) DO UPDATE SET
                project_id = EXCLUDED.project_id,
                manager = EXCLUDED.manager,
                manager_external_id = EXCLUDED.manager_external_id,
                client = EXCLUDED.client,
                call_type = EXCLUDED.call_type,
                connection_title = EXCLUDED.connection_title,
                space_id = EXCLUDED.space_id,
                call_created_at = EXCLUDED.call_created_at,
                call_completed_at = EXCLUDED.call_completed_at,
                scored_at = EXCLUDED.scored_at,
                rescored_at = EXCLUDED.rescored_at,
                duration_seconds = EXCLUDED.duration_seconds,
                mark = EXCLUDED.mark,
                total_score = EXCLUDED.total_score,
                max_score = EXCLUDED.max_score,
                file_id = EXCLUDED.file_id,
                file_name = EXCLUDED.file_name,
                file_extension = EXCLUDED.file_extension,
                file_size_kb = EXCLUDED.file_size_kb,
                file_is_deleted = EXCLUDED.file_is_deleted,
                manager_speech_speed = EXCLUDED.manager_speech_speed,
                manager_speech_part = EXCLUDED.manager_speech_part,
                client_speech_speed = EXCLUDED.client_speech_speed,
                client_speech_part = EXCLUDED.client_speech_part,
                emotions = EXCLUDED.emotions,
                is_transcription = EXCLUDED.is_transcription,
                is_scored = EXCLUDED.is_scored,
                transcription_failed_attempts = EXCLUDED.transcription_failed_attempts,
                field1 = EXCLUDED.field1,
                field2 = EXCLUDED.field2,
                field3 = EXCLUDED.field3,
                field4 = EXCLUDED.field4,
                field5 = EXCLUDED.field5,
                field6 = EXCLUDED.field6,
                field_ai = EXCLUDED.field_ai,
                additional_fields = EXCLUDED.additional_fields,
                call_metadata = EXCLUDED.call_metadata,
                updated_at = EXCLUDED.updated_at`);
    }

    private async loadMetricScores(callIds: number[]): Promise<Map<bigint, CallMetricScore[]>> {
        if (callIds.length === 0) return new Map();
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT call_id, metric_id::text AS metric_id, metric_group_id::text AS metric_group_id,
                   score_value, max_score, is_sum_score, reason, recommendations, is_exception,
                   to_jsonb(citations) AS citations, edited_by, edited_at
            FROM vocal_ai_call_metric_scores
            WHERE call_id = ANY(${sql.array(callIds, 'int8')})
            ORDER BY call_id, metric_id`);
        return groupByCall(rows, (raw) => metricScoreRow.parse(raw), toMetricScore);
    }

    private async loadGroupScores(callIds: number[]): Promise<Map<bigint, CallGroupScore[]>> {
        if (callIds.length === 0) return new Map();
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT call_id, group_id::text AS group_id, score_sum, score_sum_max
            FROM vocal_ai_call_group_scores
            WHERE call_id = ANY(${sql.array(callIds, 'int8')})
            ORDER BY call_id, group_id`);
        return groupByCall(
            rows,
            (raw) => groupScoreRow.parse(raw),
            (row) =>
                new CallGroupScore({
                    callId: Number(row.call_id),
                    groupId: row.group_id,
                    scoreSum: row.score_sum,
                    scoreSumMax: row.score_sum_max,
                }),
        );
    }

    private async loadTags(callIds: number[]): Promise<Map<bigint, CallTag[]>> {
        if (callIds.length === 0) return new Map();
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT ct.call_id, tv.tag_id::text AS tag_id, ct.tag_value_id::text AS tag_value_id
            FROM vocal_ai_call_tags ct
            JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id
            WHERE ct.call_id = ANY(${sql.array(callIds, 'int8')})
            ORDER BY ct.call_id, ct.tag_value_id`);
        return groupByCall(
            rows,
            (raw) => tagRow.parse(raw),
            (row) =>
                new CallTag({
                    callId: Number(row.call_id),
                    tagId: row.tag_id,
                    tagValueId: row.tag_value_id,
                }),
        );
    }

    private async loadSummaries(callIds: number[]): Promise<Map<bigint, CallSummary[]>> {
        if (callIds.length === 0) return new Map();
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT call_id, summary_type_id::text AS summary_type_id, summary_text
            FROM vocal_ai_call_summaries
            WHERE call_id = ANY(${sql.array(callIds, 'int8')})
            ORDER BY call_id, summary_type_id`);
        return groupByCall(
            rows,
            (raw) => summaryRow.parse(raw),
            (row) =>
                new CallSummary({
                    callId: Number(row.call_id),
                    summaryTypeId: row.summary_type_id,
                    summaryText: row.summary_text,
                }),
        );
    }
}

async function ensureProject(executor: CommonQueryMethods, projectId: string): Promise<void> {
    await executor.query(sql.unsafe`
        INSERT INTO vocal_ai_projects (project_id, title)
        VALUES (${projectId}, ${projectId})
        ON CONFLICT (project_id) DO NOTHING`);
}
