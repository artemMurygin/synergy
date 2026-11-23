import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';
import { migrateBefore } from './testing/migrate-before';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

type Row = Record<string, unknown>;

describe.skipIf(adminUrl === undefined)('045_vocal_ai_speech_analytics_indexes migration', () => {
    const dbName = `vocal_ai_speech_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const query = async (sql: string, params: unknown[] = []): Promise<Row[]> =>
        (await client.query<Row>(sql, params)).rows;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);

        // Данные формата 043 (до индексов и tsvector).
        await migrateBefore(dbUrl, '045');
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        await query(`INSERT INTO vocal_ai_projects (project_id, title) VALUES ('p1', 'Проект')`);
        await query(`INSERT INTO vocal_ai_calls (call_id, project_id) VALUES (1, 'p1')`);
        await query(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (10, 'p1', 'М')`,
        );
        await query(
            `INSERT INTO vocal_ai_summary_types (summary_type_id, project_id, title)
             VALUES (20, 'p1', 'Итог')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_summaries (call_id, summary_type_id, summary_text)
             VALUES (1, 20, 'Клиент спрашивал про скидки на обучение')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_metric_scores
                (call_id, metric_id, score_value, max_score, reason, recommendations)
             VALUES (1, 10, 5, 10, 'Менеджер не предложил рассрочку', 'Предлагать договоры заранее')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_transcript_lines
                (call_id, line_index, line_id, speaker_name, speaker_role,
                 start_time_seconds, end_time_seconds, text)
             VALUES (1, 0, 9001, 'Иван', 'client', 0, 1, 'Здравствуйте, интересуют вебинары')`,
        );

        await migrate(dbUrl);
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('fills generated tsvector columns for existing rows', async () => {
        const [s] = await query(
            `SELECT summary_tsv IS NOT NULL AS ok FROM vocal_ai_call_summaries`,
        );
        const [m] = await query(
            `SELECT reason_tsv IS NOT NULL AS ok FROM vocal_ai_call_metric_scores`,
        );
        const [t] = await query(
            `SELECT text_tsv IS NOT NULL AS ok FROM vocal_ai_call_transcript_lines`,
        );
        expect([s.ok, m.ok, t.ok]).toEqual([true, true, true]);
    });

    it('finds summaries by a word form', async () => {
        const rows = await query(
            `SELECT call_id FROM vocal_ai_call_summaries
             WHERE summary_tsv @@ to_tsquery('russian', 'скидка')`,
        );
        expect(rows).toHaveLength(1);
    });

    it('finds metric rows by reason and by recommendations word forms', async () => {
        const byReason = await query(
            `SELECT 1 FROM vocal_ai_call_metric_scores
             WHERE reason_tsv @@ to_tsquery('russian', 'рассрочки')`,
        );
        const byRecommendation = await query(
            `SELECT 1 FROM vocal_ai_call_metric_scores
             WHERE reason_tsv @@ to_tsquery('russian', 'договор')`,
        );
        expect(byReason).toHaveLength(1);
        expect(byRecommendation).toHaveLength(1);
    });

    it('finds transcript lines by a word form', async () => {
        const rows = await query(
            `SELECT 1 FROM vocal_ai_call_transcript_lines
             WHERE text_tsv @@ to_tsquery('russian', 'вебинар')`,
        );
        expect(rows).toHaveLength(1);
    });

    it('keeps tsvector NULL-safe when reason and recommendations are NULL', async () => {
        await query(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (11, 'p1', 'М2')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_metric_scores (call_id, metric_id, score_value, max_score)
             VALUES (1, 11, 1, 2)`,
        );
        const [row] = await query(
            `SELECT reason_tsv IS NOT NULL AS ok FROM vocal_ai_call_metric_scores WHERE metric_id = 11`,
        );
        expect(row.ok).toBe(true);
    });

    it('creates GIN indexes on tsvector columns', async () => {
        const rows = await query(
            `SELECT indexdef FROM pg_indexes
             WHERE tablename IN ('vocal_ai_call_summaries', 'vocal_ai_call_metric_scores',
                                 'vocal_ai_call_transcript_lines')
               AND indexdef ILIKE '%USING gin%'`,
        );
        const defs = rows.map((r) => String(r.indexdef));
        for (const column of ['summary_tsv', 'reason_tsv', 'text_tsv']) {
            expect(defs.some((d) => d.includes(column))).toBe(true);
        }
    });

    it.each([
        ['vocal_ai_calls', '(manager_external_id, call_created_at)'],
        ['vocal_ai_calls', '(call_completed_at)'],
        ['vocal_ai_calls', '(scored_at)'],
        ['vocal_ai_call_tags', '(tag_value_id, call_id)'],
        ['vocal_ai_call_metric_scores', '(metric_id, call_id) INCLUDE'],
        ['vocal_ai_call_group_scores', '(group_id, call_id)'],
    ])('has an index on %s %s', async (table, columns) => {
        const rows = await query(`SELECT indexdef FROM pg_indexes WHERE tablename = $1`, [table]);
        expect(rows.some((r) => String(r.indexdef).includes(columns))).toBe(true);
    });

    it('covers score columns in the metric index (INCLUDE)', async () => {
        const rows = await query(
            `SELECT indexdef FROM pg_indexes
             WHERE tablename = 'vocal_ai_call_metric_scores' AND indexdef LIKE '%INCLUDE%'`,
        );
        const def = String(rows[0]?.indexdef);
        expect(def).toContain('score_value');
        expect(def).toContain('max_score');
        expect(def).toContain('is_exception');
    });

    it('keeps existing data', async () => {
        const rows = await query(`SELECT call_id FROM vocal_ai_calls`);
        expect(rows).toHaveLength(1);
    });
});
