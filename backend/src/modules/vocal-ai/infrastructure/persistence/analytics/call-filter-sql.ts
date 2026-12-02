import { sql, type FragmentSqlToken } from 'slonik';
import type {
    CallFilter,
    FieldsCondition,
    MetricCondition,
    NumberRange,
    PeriodBy,
} from '../../../domain/analytics/call-filter.value-object';

/** Алиас таблицы звонков, который должен использовать внешний запрос. */
export const CALL_ALIAS = 'c';

export interface CallFilterSql {
    /** `WHERE ...` из условий (И) или пустой фрагмент, если фильтр пуст. */
    fragment: FragmentSqlToken;
    /** Отдельные условия (без `WHERE`) для запросов, добавляющих свои. */
    conditions: readonly FragmentSqlToken[];
}

const PERIOD_COLUMN: Record<PeriodBy, FragmentSqlToken> = {
    created: sql.fragment`c.call_created_at`,
    completed: sql.fragment`c.call_completed_at`,
    scored: sql.fragment`c.scored_at`,
};

const FIELD_COLUMN: Record<keyof FieldsCondition, FragmentSqlToken> = {
    field1: sql.fragment`c.field1`,
    field2: sql.fragment`c.field2`,
    field3: sql.fragment`c.field3`,
    field4: sql.fragment`c.field4`,
    field5: sql.fragment`c.field5`,
    field6: sql.fragment`c.field6`,
    fieldAi: sql.fragment`c.field_ai`,
};

const EMPLOYEE_KEY = sql.fragment`COALESCE(
    NULLIF(lower(btrim(c.manager_external_id)), ''),
    'name:' || replace(lower(btrim(c.manager)), 'ё', 'е')
)`;

const CALL_PERCENT = sql.fragment`(c.total_score / NULLIF(c.max_score, 0) * 100)`;

function textArray(values: readonly string[]): FragmentSqlToken {
    return sql.fragment`${sql.array([...values], 'text')}`;
}

function bigintArray(values: readonly string[]): FragmentSqlToken {
    return sql.fragment`${sql.array([...values], 'text')}::bigint[]`;
}

function rangeConditions(
    expression: FragmentSqlToken,
    range: NumberRange | undefined,
): FragmentSqlToken[] {
    const result: FragmentSqlToken[] = [];
    if (range?.min !== undefined) {
        result.push(sql.fragment`${expression} >= ${range.min}`);
    }
    if (range?.max !== undefined) {
        result.push(sql.fragment`${expression} <= ${range.max}`);
    }
    return result;
}

function and(parts: readonly FragmentSqlToken[]): FragmentSqlToken {
    return sql.fragment`${sql.join([...parts], sql.fragment` AND `)}`;
}

function or(parts: readonly FragmentSqlToken[]): FragmentSqlToken {
    return sql.fragment`(${sql.join([...parts], sql.fragment` OR `)})`;
}

/**
 * Единый фильтр звонков -> SQL. Только `sql.fragment` с параметрами и whitelist-словарями
 * колонок: идентификаторы и значения агента в текст запроса не попадают.
 */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- контракт: CallFilterSqlBuilder.build(filter)
export class CallFilterSqlBuilder {
    static build(filter: CallFilter): CallFilterSql {
        const conditions: FragmentSqlToken[] = [
            ...CallFilterSqlBuilder.callColumns(filter),
            ...CallFilterSqlBuilder.problem(filter),
            ...CallFilterSqlBuilder.metrics(filter),
            ...CallFilterSqlBuilder.tags(filter),
            ...CallFilterSqlBuilder.text(filter),
        ];
        const fragment =
            conditions.length === 0 ? sql.fragment`` : sql.fragment`WHERE ${and(conditions)}`;
        return { fragment, conditions };
    }

    private static callColumns(filter: CallFilter): FragmentSqlToken[] {
        const result: FragmentSqlToken[] = [];
        if (filter.projectIds.length > 0) {
            result.push(sql.fragment`c.project_id = ANY(${textArray(filter.projectIds)})`);
        }
        if (filter.employeeKeys.length > 0) {
            const keys = filter.employeeKeys.map((key) => key.value);
            result.push(sql.fragment`${EMPLOYEE_KEY} = ANY(${textArray(keys)})`);
        }
        if (filter.excludedEmployeeKeys.length > 0) {
            const keys = filter.excludedEmployeeKeys.map((key) => key.value);
            result.push(
                sql.fragment`NOT (COALESCE(${EMPLOYEE_KEY}, '') = ANY(${textArray(keys)}))`,
            );
        }
        // Границы периода уже абсолютные моменты (Europe/Moscow считает разрешатель фильтра): [from, to).
        const periodColumn = PERIOD_COLUMN[filter.period.by];
        if (filter.period.from !== undefined) {
            result.push(sql.fragment`${periodColumn} >= ${sql.timestamp(filter.period.from)}`);
        }
        if (filter.period.to !== undefined) {
            result.push(sql.fragment`${periodColumn} < ${sql.timestamp(filter.period.to)}`);
        }
        if (filter.callTypes.length > 0) {
            result.push(sql.fragment`c.call_type = ANY(${textArray(filter.callTypes)})`);
        }
        result.push(...rangeConditions(sql.fragment`c.duration_seconds`, filter.durationSeconds));
        result.push(...rangeConditions(sql.fragment`c.total_score`, filter.score));
        result.push(...rangeConditions(CALL_PERCENT, filter.scorePercent));
        for (const [field, values] of Object.entries(filter.fields) as [
            keyof FieldsCondition,
            string[] | undefined,
        ][]) {
            if (values !== undefined && values.length > 0) {
                result.push(sql.fragment`${FIELD_COLUMN[field]} = ANY(${textArray(values)})`);
            }
        }
        if (filter.hasTranscript === true) {
            result.push(sql.fragment`c.detail_synced_at IS NOT NULL`);
        } else if (filter.hasTranscript === false) {
            result.push(sql.fragment`c.detail_synced_at IS NULL`);
        }
        return result;
    }

    /** Правило проекта вычислимо только для SCORE_BELOW + PERCENT + порог; иначе условие не совпадает. */
    private static problem(filter: CallFilter): FragmentSqlToken[] {
        if (filter.problem === undefined) {
            return [];
        }
        const comparison = filter.problem
            ? sql.fragment`${CALL_PERCENT} < p.problem_call_threshold`
            : sql.fragment`${CALL_PERCENT} >= p.problem_call_threshold`;
        return [
            sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_projects p
                WHERE p.project_id = c.project_id
                  AND p.problem_call_mode = 'SCORE_BELOW'
                  AND p.problem_call_unit = 'PERCENT'
                  AND p.problem_call_threshold IS NOT NULL
                  AND ${comparison}
            )`,
        ];
    }

    private static metrics(filter: CallFilter): FragmentSqlToken[] {
        const result: FragmentSqlToken[] = filter.metrics.map((metric) =>
            CallFilterSqlBuilder.metric(metric),
        );
        for (const group of filter.metricGroups) {
            const percent = sql.fragment`(gs.score_sum / NULLIF(gs.score_sum_max, 0) * 100)`;
            const parts = [
                sql.fragment`gs.call_id = c.call_id`,
                sql.fragment`gs.group_id = ${group.groupId}::bigint`,
                ...rangeConditions(percent, group.scorePercent),
            ];
            result.push(
                sql.fragment`EXISTS (SELECT 1 FROM vocal_ai_call_group_scores gs WHERE ${and(parts)})`,
            );
        }
        return result;
    }

    private static metric(metric: MetricCondition): FragmentSqlToken {
        const percent = sql.fragment`((ms.score_value - m.min_score) / NULLIF(m.max_score - m.min_score, 0) * 100)`;
        const parts: FragmentSqlToken[] = [
            sql.fragment`ms.call_id = c.call_id`,
            sql.fragment`ms.metric_id = ${metric.metricId}::bigint`,
        ];
        const ranges = [
            ...rangeConditions(percent, metric.scorePercent),
            ...rangeConditions(sql.fragment`ms.score_value`, metric.score),
        ];
        if (ranges.length > 0) {
            // Исключения не имеют осмысленного балла: в диапазонах не участвуют.
            parts.push(sql.fragment`NOT ms.is_exception`, ...ranges);
        }
        if (metric.status === 'failed') {
            parts.push(
                sql.fragment`NOT ms.is_exception`,
                sql.fragment`ms.score_value < ms.max_score`,
            );
        } else if (metric.status === 'passed') {
            parts.push(
                sql.fragment`NOT ms.is_exception`,
                sql.fragment`ms.score_value >= ms.max_score`,
            );
        } else if (metric.status === 'exception') {
            parts.push(sql.fragment`ms.is_exception`);
        }
        return sql.fragment`EXISTS (
            SELECT 1 FROM vocal_ai_call_metric_scores ms
            JOIN vocal_ai_metrics m ON m.metric_id = ms.metric_id
            WHERE ${and(parts)}
        )`;
    }

    private static tags(filter: CallFilter): FragmentSqlToken[] {
        const result: FragmentSqlToken[] = [];
        const { anyOf, allOf, noneOf } = filter.tags;
        if (anyOf.length > 0) {
            result.push(sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_call_tags ct
                WHERE ct.call_id = c.call_id AND ct.tag_value_id = ANY(${bigintArray(anyOf)})
            )`);
        }
        for (const value of allOf) {
            result.push(sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_call_tags ct
                WHERE ct.call_id = c.call_id AND ct.tag_value_id = ${value}::bigint
            )`);
        }
        if (noneOf.length > 0) {
            result.push(sql.fragment`NOT EXISTS (
                SELECT 1 FROM vocal_ai_call_tags ct
                WHERE ct.call_id = c.call_id AND ct.tag_value_id = ANY(${bigintArray(noneOf)})
            )`);
        }
        return result;
    }

    private static text(filter: CallFilter): FragmentSqlToken[] {
        const text = filter.text;
        if (text === undefined) {
            return [];
        }
        const query = sql.fragment`websearch_to_tsquery('russian', ${text.query})`;
        const sources: FragmentSqlToken[] = [];
        if (text.in.includes('summaries')) {
            const types =
                text.summaryTypeIds !== undefined && text.summaryTypeIds.length > 0
                    ? sql.fragment` AND s.summary_type_id = ANY(${bigintArray(text.summaryTypeIds)})`
                    : sql.fragment``;
            sources.push(sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_call_summaries s
                WHERE s.call_id = c.call_id AND s.summary_tsv @@ ${query}${types}
            )`);
        }
        if (text.in.includes('metric_reasons')) {
            sources.push(sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_call_metric_scores r
                WHERE r.call_id = c.call_id AND r.reason_tsv @@ ${query}
            )`);
        }
        if (text.in.includes('transcript')) {
            sources.push(sql.fragment`EXISTS (
                SELECT 1 FROM vocal_ai_call_transcript_lines t
                WHERE t.call_id = c.call_id AND t.text_tsv @@ ${query}
            )`);
        }
        return sources.length === 0 ? [] : [or(sources)];
    }
}
