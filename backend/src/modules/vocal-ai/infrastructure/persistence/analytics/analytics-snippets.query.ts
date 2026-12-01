import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import type { CallSnippet } from '../../../domain/analytics/analytics-results';
import type { TextCondition } from '../../../domain/analytics/call-filter.value-object';

export const SNIPPETS_PER_CALL = 3;
export const SNIPPET_MAX_CHARS = 160;

const ROW = z.object({
    call_id: z.union([z.number(), z.bigint(), z.string()]),
    source: z.enum(['summary', 'metric_reason']),
    snippet: z.string(),
});

const MATCH_ROW = z.object({ call_id: z.union([z.number(), z.bigint(), z.string()]) });

const HEADLINE_OPTIONS = 'StartSel=«, StopSel=», MaxFragments=1, MinWords=3, MaxWords=18';

function clip(text: string): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= SNIPPET_MAX_CHARS) {
        return flat;
    }
    return `${flat.slice(0, SNIPPET_MAX_CHARS - 1)}…`;
}

/**
 * Фрагменты `ts_headline` для звонков текущей страницы: до 3 на звонок, <= 160 символов,
 * с источником (саммари / причина метрики). Реплики расшифровки не выбираются никогда.
 * Подсветка только для отобранных строк.
 */
export async function loadSnippets(
    connection: CommonQueryMethods,
    callIds: readonly number[],
    text: TextCondition,
): Promise<Map<number, CallSnippet[]>> {
    const result = new Map<number, CallSnippet[]>();
    if (callIds.length === 0) {
        return result;
    }
    const ids = sql.fragment`${sql.array([...callIds], 'int8')}`;
    const query = sql.fragment`websearch_to_tsquery('russian', ${text.query})`;
    const parts: ReturnType<typeof sql.fragment>[] = [];
    if (text.in.includes('summaries')) {
        const types =
            text.summaryTypeIds !== undefined && text.summaryTypeIds.length > 0
                ? sql.fragment` AND s.summary_type_id = ANY(${sql.array([...text.summaryTypeIds], 'text')}::bigint[])`
                : sql.fragment``;
        parts.push(sql.fragment`
            SELECT s.call_id, 1 AS rank, s.summary_type_id AS ord, 'summary'::text AS source,
                   s.summary_text AS body
            FROM vocal_ai_call_summaries s
            WHERE s.call_id = ANY(${ids}) AND s.summary_tsv @@ ${query}${types}`);
    }
    if (text.in.includes('metric_reasons')) {
        parts.push(sql.fragment`
            SELECT r.call_id, 2 AS rank, r.metric_id AS ord, 'metric_reason'::text AS source,
                   concat_ws(' ', r.reason, r.recommendations) AS body
            FROM vocal_ai_call_metric_scores r
            WHERE r.call_id = ANY(${ids}) AND r.reason_tsv @@ ${query}`);
    }
    if (parts.length === 0) {
        return result;
    }
    const matches = sql.fragment`${sql.join(parts, sql.fragment` UNION ALL `)}`;
    const rows = await connection.any(
        sql.type(ROW)`
            WITH matches AS (${matches}),
            limited AS (
                SELECT m.*, row_number() OVER (
                    PARTITION BY m.call_id ORDER BY m.rank, m.ord
                ) AS rn
                FROM matches m
            )
            SELECT l.call_id, l.source,
                   ts_headline('russian', l.body, ${query}, ${HEADLINE_OPTIONS}) AS snippet
            FROM limited l
            WHERE l.rn <= ${SNIPPETS_PER_CALL}
            ORDER BY l.call_id, l.rn`,
    );
    for (const row of rows) {
        const id = Number(row.call_id);
        const list = result.get(id) ?? [];
        list.push({ source: row.source, text: clip(row.snippet) });
        result.set(id, list);
    }
    return result;
}

/**
 * Совпадение расшифровки с запросом для звонков страницы: один запрос `EXISTS` по `text_tsv`
 * (GIN), без выборки текста реплик. Возвращает id звонков, где совпадение есть.
 */
export async function loadTranscriptMatches(
    connection: CommonQueryMethods,
    callIds: readonly number[],
    text: TextCondition,
): Promise<Set<number>> {
    if (callIds.length === 0) {
        return new Set();
    }
    const rows = await connection.any(
        sql.type(MATCH_ROW)`
            SELECT c.call_id
            FROM unnest(${sql.array([...callIds], 'int8')}) AS c(call_id)
            WHERE EXISTS (
                SELECT 1 FROM vocal_ai_call_transcript_lines t
                WHERE t.call_id = c.call_id
                  AND t.text_tsv @@ websearch_to_tsquery('russian', ${text.query})
            )`,
    );
    return new Set(rows.map((r) => Number(r.call_id)));
}
