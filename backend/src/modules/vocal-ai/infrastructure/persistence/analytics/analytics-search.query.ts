import { sql, type CommonQueryMethods, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import type { CallSearchItem } from '../../../domain/analytics/analytics-results';
import type { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import type { SearchSpec } from '../../../domain/analytics/search-spec.value-object';
import { CALL_SCORE_PCT_SQL, PROBLEM_CALL_SQL } from './analytics-sql-catalog';
import { loadSnippets, loadTranscriptMatches } from './analytics-snippets.query';
import { CallFilterSqlBuilder } from './call-filter-sql';

const id = z.union([z.number(), z.bigint(), z.string()]);
const num = z.union([z.number(), z.string()]).nullable();

const CALL_ROW = z.object({
    call_id: id,
    call_created_at: z.union([z.date(), z.number(), z.string()]).nullable(),
    employee: z.string().nullable(),
    project_id: z.string().nullable(),
    space_id: z.string().nullable(),
    project_title: z.string().nullable(),
    duration_seconds: num,
    score_percent: num,
    problem: z.boolean().nullable(),
});
const TOTAL_ROW = z.object({ total: id });
const TAG_ROW = z.object({
    call_id: id,
    tag_id: id,
    tag_name: z.string(),
    value_id: id,
    value: z.string(),
});
const METRIC_ROW = z.object({
    call_id: id,
    metric_id: id,
    name: z.string(),
    score: num,
    max_score: num,
});
const GROUP_ROW = z.object({
    call_id: id,
    group_id: id,
    name: z.string(),
    score_percent: num,
});
const SUMMARY_ROW = z.object({
    call_id: id,
    type_id: id,
    type: z.string(),
    text: z.string(),
});

const toNumber = (value: string | number | null): number | null =>
    value === null ? null : Math.round(Number(value) * 10) / 10;

const toIso = (value: Date | number | string | null): string | null => {
    if (value === null) {
        return null;
    }
    return (value instanceof Date ? value : new Date(value)).toISOString();
};

function orderBy(spec: SearchSpec): FragmentSqlToken {
    const dir = spec.sort.dir === 'asc' ? sql.fragment`ASC` : sql.fragment`DESC`;
    // Идентификатор звонка - стабильный tie-break для пагинации.
    return spec.sort.by === 'score'
        ? sql.fragment`${CALL_SCORE_PCT_SQL} ${dir} NULLS LAST, c.call_id DESC`
        : sql.fragment`c.call_created_at ${dir} NULLS LAST, c.call_id DESC`;
}

/**
 * Поиск звонков: компактные карточки (без номеров клиентов) + `total` по всему фильтру.
 * `include` добавляет теги/метрики/группы/саммари только по запросу, при `filter.text` -
 * фрагменты `ts_headline` (саммари/причины) и `transcriptMatch` (boolean) для звонков страницы.
 */
export async function searchCalls(
    connection: CommonQueryMethods,
    filter: CallFilter,
    spec: SearchSpec,
): Promise<{ calls: CallSearchItem[]; total: number }> {
    const { fragment: where } = CallFilterSqlBuilder.build(filter);

    const totalRow = await connection.one(
        sql.type(TOTAL_ROW)`SELECT count(*) AS total FROM vocal_ai_calls c ${where}`,
    );
    const total = Number(totalRow.total);

    const rows = await connection.any(
        sql.type(CALL_ROW)`
            SELECT c.call_id, c.call_created_at, c.manager AS employee,
                   c.project_id, COALESCE(p.space_id, c.space_id)::text AS space_id,
                   p.title AS project_title, c.duration_seconds,
                   ${CALL_SCORE_PCT_SQL} AS score_percent,
                   ${PROBLEM_CALL_SQL} AS problem
            FROM vocal_ai_calls c
            LEFT JOIN vocal_ai_projects p ON p.project_id = c.project_id
            ${where}
            ORDER BY ${orderBy(spec)}
            LIMIT ${spec.limit} OFFSET ${spec.offset}`,
    );

    const calls: CallSearchItem[] = rows.map((r) => ({
        id: String(r.call_id),
        callCreatedAt: toIso(r.call_created_at),
        employee: r.employee,
        projectId: r.project_id,
        spaceId: r.space_id,
        projectTitle: r.project_title,
        durationSeconds: r.duration_seconds === null ? null : Number(r.duration_seconds),
        scorePercent: toNumber(r.score_percent),
        problem: r.problem,
    }));
    if (calls.length === 0) {
        return { calls, total };
    }
    const byId = new Map(calls.map((c) => [c.id, c]));
    const ids = sql.fragment`${sql.array(
        calls.map((c) => Number(c.id)),
        'int8',
    )}`;

    if (spec.include.includes('tags')) {
        const tags = await connection.any(
            sql.type(TAG_ROW)`
                SELECT ct.call_id, t.tag_id, t.title AS tag_name, tv.tag_value_id AS value_id, tv.value
                FROM vocal_ai_call_tags ct
                JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id
                JOIN vocal_ai_tags t ON t.tag_id = tv.tag_id
                WHERE ct.call_id = ANY(${ids})
                ORDER BY ct.call_id, t.tag_id, tv.tag_value_id`,
        );
        for (const c of calls) c.tags = [];
        for (const r of tags) {
            byId.get(String(r.call_id))?.tags?.push({
                tagId: String(r.tag_id),
                tagName: r.tag_name,
                valueId: String(r.value_id),
                value: r.value,
            });
        }
    }
    if (spec.include.includes('metrics')) {
        const metrics = await connection.any(
            sql.type(METRIC_ROW)`
                SELECT ms.call_id, m.metric_id, m.title AS name, ms.score_value AS score, ms.max_score
                FROM vocal_ai_call_metric_scores ms
                JOIN vocal_ai_metrics m ON m.metric_id = ms.metric_id
                WHERE ms.call_id = ANY(${ids})
                ORDER BY ms.call_id, m.metric_id`,
        );
        for (const c of calls) c.metrics = [];
        for (const r of metrics) {
            byId.get(String(r.call_id))?.metrics?.push({
                metricId: String(r.metric_id),
                name: r.name,
                score: toNumber(r.score),
                maxScore: toNumber(r.max_score),
            });
        }
    }
    if (spec.include.includes('groups')) {
        const groups = await connection.any(
            sql.type(GROUP_ROW)`
                SELECT gs.call_id, g.group_id, g.name,
                       gs.score_sum / NULLIF(gs.score_sum_max, 0) * 100 AS score_percent
                FROM vocal_ai_call_group_scores gs
                JOIN vocal_ai_metric_groups g ON g.group_id = gs.group_id
                WHERE gs.call_id = ANY(${ids})
                ORDER BY gs.call_id, g.group_id`,
        );
        for (const c of calls) c.groups = [];
        for (const r of groups) {
            byId.get(String(r.call_id))?.groups?.push({
                groupId: String(r.group_id),
                name: r.name,
                scorePercent: toNumber(r.score_percent),
            });
        }
    }
    if (spec.include.includes('summaries')) {
        const summaries = await connection.any(
            sql.type(SUMMARY_ROW)`
                SELECT s.call_id, st.summary_type_id AS type_id, st.title AS type,
                       s.summary_text AS text
                FROM vocal_ai_call_summaries s
                JOIN vocal_ai_summary_types st ON st.summary_type_id = s.summary_type_id
                WHERE s.call_id = ANY(${ids})
                ORDER BY s.call_id, st.summary_type_id`,
        );
        for (const c of calls) c.summaries = [];
        for (const r of summaries) {
            byId.get(String(r.call_id))?.summaries?.push({
                typeId: String(r.type_id),
                type: r.type,
                text: r.text,
            });
        }
    }
    if (filter.text !== undefined) {
        const snippets = await loadSnippets(
            connection,
            calls.map((c) => Number(c.id)),
            filter.text,
        );
        const pageIds = calls.map((c) => Number(c.id));
        if (filter.text.in.some((s) => s !== 'transcript')) {
            for (const c of calls) c.snippets = snippets.get(Number(c.id)) ?? [];
        }
        if (filter.text.in.includes('transcript')) {
            const matched = await loadTranscriptMatches(connection, pageIds, filter.text);
            for (const c of calls) c.transcriptMatch = matched.has(Number(c.id));
        }
    }
    return { calls, total };
}
