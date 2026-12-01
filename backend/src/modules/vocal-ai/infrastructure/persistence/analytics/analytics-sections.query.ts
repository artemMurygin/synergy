import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import type { CallSections } from '../../../domain/analytics/analytics-results';
import type {
    CallSection,
    CallSectionsSpec,
} from '../../../domain/analytics/call-sections-spec.value-object';

const id = z.union([z.bigint(), z.number(), z.string()]);

const MAIN_ROW = z.object({
    project_id: z.string(),
    project_title: z.string().nullable(),
    manager: z.string().nullable(),
    manager_external_id: z.string().nullable(),
    call_type: z.string().nullable(),
    call_created_at: z.number().nullable(),
    call_completed_at: z.number().nullable(),
    scored_at: z.number().nullable(),
    duration_seconds: z.number().nullable(),
    total_score: z.number().nullable(),
    max_score: z.number().nullable(),
    score_percent: z.number().nullable(),
    field1: z.string().nullable(),
    field2: z.string().nullable(),
    field3: z.string().nullable(),
    field4: z.string().nullable(),
    field5: z.string().nullable(),
    field6: z.string().nullable(),
    field_ai: z.string().nullable(),
});
const METRIC_ROW = z.object({
    metric_id: id,
    name: z.string(),
    score_value: z.number(),
    max_score: z.number(),
    is_exception: z.boolean(),
    reason: z.string().nullable(),
    recommendations: z.string().nullable(),
});
const GROUP_ROW = z.object({
    group_id: id,
    name: z.string(),
    score_sum: z.number(),
    score_sum_max: z.number(),
});
const TAG_ROW = z.object({
    tag_id: id,
    tag_name: z.string(),
    tag_value_id: id,
    value: z.string(),
});
const SUMMARY_ROW = z.object({ type_id: id, type: z.string(), text: z.string() });
const IDENTITY_ROW = z.object({ project_id: z.string(), space_id: z.string().nullable() });

const pct = (score: number | null, max: number | null): number | null =>
    score === null || max === null || max === 0 ? null : Math.round((score / max) * 1000) / 10;

/** Карточка звонка по разделам: только запрошенные разделы; `null`, если звонка нет. */
export async function getSections(
    connection: CommonQueryMethods,
    callId: number,
    spec: CallSectionsSpec,
): Promise<CallSections | null> {
    // Пространство проекта важнее пространства звонка.
    const identity = await connection.maybeOne(
        sql.type(IDENTITY_ROW)`
            SELECT c.project_id, COALESCE(p.space_id, c.space_id)::text AS space_id
            FROM vocal_ai_calls c
            LEFT JOIN vocal_ai_projects p ON p.project_id = c.project_id
            WHERE c.call_id = ${callId}`,
    );
    if (identity === null) return null;

    const wanted = new Set<CallSection>(spec.sections);
    const sections: CallSections['sections'] = {};

    if (wanted.has('main')) {
        const r = await connection.one(
            sql.type(MAIN_ROW)`
                SELECT c.project_id, p.title AS project_title, c.manager, c.manager_external_id,
                       c.call_type,
                       extract(epoch FROM c.call_created_at)::float8 AS call_created_at,
                       extract(epoch FROM c.call_completed_at)::float8 AS call_completed_at,
                       extract(epoch FROM c.scored_at)::float8 AS scored_at,
                       c.duration_seconds, c.total_score, c.max_score,
                       (c.total_score / NULLIF(c.max_score, 0) * 100) AS score_percent,
                       c.field1, c.field2, c.field3, c.field4, c.field5, c.field6, c.field_ai
                FROM vocal_ai_calls c
                LEFT JOIN vocal_ai_projects p ON p.project_id = c.project_id
                WHERE c.call_id = ${callId}`,
        );
        const iso = (s: number | null): string | null =>
            s === null ? null : new Date(s * 1000).toISOString();
        sections.main = {
            projectId: r.project_id,
            projectTitle: r.project_title,
            employee: r.manager,
            managerId: r.manager_external_id,
            callType: r.call_type,
            callCreatedAt: iso(r.call_created_at),
            callCompletedAt: iso(r.call_completed_at),
            scoredAt: iso(r.scored_at),
            durationSeconds: r.duration_seconds,
            totalScore: r.total_score,
            maxScore: r.max_score,
            scorePercent: r.score_percent === null ? null : Math.round(r.score_percent * 10) / 10,
            fields: {
                field1: r.field1,
                field2: r.field2,
                field3: r.field3,
                field4: r.field4,
                field5: r.field5,
                field6: r.field6,
                fieldAi: r.field_ai,
            },
        };
    }

    if (wanted.has('metrics')) {
        const rows = await connection.any(
            sql.type(METRIC_ROW)`
                SELECT s.metric_id, m.title AS name, s.score_value, s.max_score, s.is_exception,
                       s.reason, s.recommendations
                FROM vocal_ai_call_metric_scores s
                JOIN vocal_ai_metrics m ON m.metric_id = s.metric_id
                WHERE s.call_id = ${callId}
                ORDER BY s.metric_id`,
        );
        sections.metrics = rows.map((r) => ({
            metricId: String(r.metric_id),
            name: r.name,
            score: r.score_value,
            maxScore: r.max_score,
            isException: r.is_exception,
            reason: r.reason,
            recommendations: r.recommendations,
        }));
    }

    if (wanted.has('groups')) {
        const rows = await connection.any(
            sql.type(GROUP_ROW)`
                SELECT g.group_id, mg.name, g.score_sum, g.score_sum_max
                FROM vocal_ai_call_group_scores g
                JOIN vocal_ai_metric_groups mg ON mg.group_id = g.group_id
                WHERE g.call_id = ${callId}
                ORDER BY g.group_id`,
        );
        sections.groups = rows.map((r) => ({
            groupId: String(r.group_id),
            name: r.name,
            score: r.score_sum,
            maxScore: r.score_sum_max,
            scorePercent: pct(r.score_sum, r.score_sum_max),
        }));
    }

    if (wanted.has('tags')) {
        const rows = await connection.any(
            sql.type(TAG_ROW)`
                SELECT t.tag_id, t.title AS tag_name, v.tag_value_id, v.value
                FROM vocal_ai_call_tags ct
                JOIN vocal_ai_tag_values v ON v.tag_value_id = ct.tag_value_id
                JOIN vocal_ai_tags t ON t.tag_id = v.tag_id
                WHERE ct.call_id = ${callId}
                ORDER BY t.tag_id, v.tag_value_id`,
        );
        sections.tags = rows.map((r) => ({
            tagId: String(r.tag_id),
            tagName: r.tag_name,
            valueId: String(r.tag_value_id),
            value: r.value,
        }));
    }

    if (wanted.has('summaries')) {
        const rows = await connection.any(
            sql.type(SUMMARY_ROW)`
                SELECT s.summary_type_id AS type_id, st.title AS type, s.summary_text AS text
                FROM vocal_ai_call_summaries s
                JOIN vocal_ai_summary_types st ON st.summary_type_id = s.summary_type_id
                WHERE s.call_id = ${callId}
                ORDER BY s.summary_type_id`,
        );
        sections.summaries = rows.map((r) => ({
            typeId: String(r.type_id),
            type: r.type,
            text: r.text,
        }));
    }

    return {
        callId: String(callId),
        projectId: identity.project_id,
        spaceId: identity.space_id,
        sections,
    };
}
