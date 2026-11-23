import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import type { TranscriptSection } from '../../../domain/analytics/analytics-results';
import type { TranscriptSpec } from '../../../domain/analytics/call-sections-spec.value-object';

export const TRANSCRIPT_FULL_MAX_LINES = 400;
export const TRANSCRIPT_AROUND_MAX_LINES = 60;

const STATE_ROW = z.object({
    detail_synced: z.boolean(),
    total_lines: z.number(),
});

const LINE_ROW = z.object({
    line_index: z.number(),
    speaker: z.string().nullable(),
    text: z.string(),
});

/**
 * Транскрипция звонка: `full` (до 400 реплик), `around_metric` (реплики вокруг цитат метрики),
 * `around_query` (реплики вокруг совпадений `websearch_to_tsquery`); окна `±window` объединяются,
 * для around_* не более 60 реплик. `not_loaded`, если детализация звонка не загружена.
 */
export async function getTranscriptFragment(
    connection: CommonQueryMethods,
    callId: number,
    spec: TranscriptSpec,
): Promise<TranscriptSection> {
    const state = await connection.maybeOne(
        sql.type(STATE_ROW)`
            SELECT (c.detail_synced_at IS NOT NULL) AS detail_synced,
                   (SELECT count(*)::int FROM vocal_ai_call_transcript_lines l
                     WHERE l.call_id = c.call_id) AS total_lines
            FROM vocal_ai_calls c
            WHERE c.call_id = ${callId}`,
    );
    if (state?.detail_synced !== true) return 'not_loaded';

    const limit = spec.mode === 'full' ? TRANSCRIPT_FULL_MAX_LINES : TRANSCRIPT_AROUND_MAX_LINES;
    let rows: readonly z.infer<typeof LINE_ROW>[];

    if (spec.mode === 'full') {
        rows = await connection.any(
            sql.type(LINE_ROW)`
                SELECT l.line_index, l.speaker_name AS speaker, l.text
                FROM vocal_ai_call_transcript_lines l
                WHERE l.call_id = ${callId}
                ORDER BY l.line_index
                LIMIT ${limit + 1}`,
        );
    } else {
        const hits =
            spec.mode === 'around_metric'
                ? sql.fragment`
                    SELECT l.line_index
                    FROM vocal_ai_call_metric_scores s
                    JOIN vocal_ai_call_transcript_lines l
                      ON l.call_id = s.call_id AND l.line_id = ANY (s.citations)
                    WHERE s.call_id = ${callId} AND s.metric_id = ${spec.metricId ?? ''}::bigint`
                : sql.fragment`
                    SELECT l.line_index
                    FROM vocal_ai_call_transcript_lines l
                    WHERE l.call_id = ${callId}
                      AND l.text_tsv @@ websearch_to_tsquery('russian', ${spec.query ?? ''})`;
        rows = await connection.any(
            sql.type(LINE_ROW)`
                WITH hits AS (${hits})
                SELECT l.line_index, l.speaker_name AS speaker, l.text
                FROM vocal_ai_call_transcript_lines l
                WHERE l.call_id = ${callId}
                  AND EXISTS (
                      SELECT 1 FROM hits h
                      WHERE l.line_index BETWEEN h.line_index - ${spec.window}
                                             AND h.line_index + ${spec.window}
                  )
                ORDER BY l.line_index
                LIMIT ${limit + 1}`,
        );
    }

    return {
        lines: rows
            .slice(0, limit)
            .map((r) => ({ index: r.line_index, speaker: r.speaker, text: r.text })),
        truncated: rows.length > limit,
        totalLines: state.total_lines,
    };
}
