-- Аналитика речи VocalAI: полнотекстовый поиск (tsvector STORED + GIN) и индексы под агрегаты.
-- Только добавление колонок и индексов, совместимо со старым кодом.
-- Миграции выполняются в транзакции, поэтому без CONCURRENTLY: на больших таблицах
-- ADD COLUMN ... STORED переписывает таблицу и держит блокировку на время создания индексов.
-- Для боевой БД с нагрузкой: сначала вручную (вне транзакции) создать индексы
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS <имя из этого файла> ON ...;
-- затем применить миграцию (CREATE INDEX IF NOT EXISTS её не блокирует).
-- Откат:
--   DROP INDEX IF EXISTS vocal_ai_call_summaries_summary_tsv_idx,
--     vocal_ai_call_metric_scores_reason_tsv_idx, vocal_ai_call_transcript_lines_text_tsv_idx,
--     vocal_ai_calls_manager_created_idx, vocal_ai_calls_completed_at_idx,
--     vocal_ai_calls_scored_at_idx, vocal_ai_call_tags_value_call_idx,
--     vocal_ai_call_metric_scores_metric_call_idx, vocal_ai_call_group_scores_group_call_idx;
--   ALTER TABLE vocal_ai_call_summaries DROP COLUMN summary_tsv;
--   ALTER TABLE vocal_ai_call_metric_scores DROP COLUMN reason_tsv;
--   ALTER TABLE vocal_ai_call_transcript_lines DROP COLUMN text_tsv;

ALTER TABLE vocal_ai_call_summaries
    ADD COLUMN summary_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('russian', coalesce(summary_text, ''))) STORED;

ALTER TABLE vocal_ai_call_metric_scores
    ADD COLUMN reason_tsv tsvector
    GENERATED ALWAYS AS (
        to_tsvector('russian', coalesce(reason, '') || ' ' || coalesce(recommendations, ''))
    ) STORED;

ALTER TABLE vocal_ai_call_transcript_lines
    ADD COLUMN text_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('russian', coalesce(text, ''))) STORED;

CREATE INDEX IF NOT EXISTS vocal_ai_call_summaries_summary_tsv_idx
    ON vocal_ai_call_summaries USING gin (summary_tsv);
CREATE INDEX IF NOT EXISTS vocal_ai_call_metric_scores_reason_tsv_idx
    ON vocal_ai_call_metric_scores USING gin (reason_tsv);
CREATE INDEX IF NOT EXISTS vocal_ai_call_transcript_lines_text_tsv_idx
    ON vocal_ai_call_transcript_lines USING gin (text_tsv);

CREATE INDEX IF NOT EXISTS vocal_ai_calls_manager_created_idx
    ON vocal_ai_calls (manager_external_id, call_created_at);
CREATE INDEX IF NOT EXISTS vocal_ai_calls_completed_at_idx ON vocal_ai_calls (call_completed_at);
CREATE INDEX IF NOT EXISTS vocal_ai_calls_scored_at_idx ON vocal_ai_calls (scored_at);

CREATE INDEX IF NOT EXISTS vocal_ai_call_tags_value_call_idx
    ON vocal_ai_call_tags (tag_value_id, call_id);
CREATE INDEX IF NOT EXISTS vocal_ai_call_metric_scores_metric_call_idx
    ON vocal_ai_call_metric_scores (metric_id, call_id)
    INCLUDE (score_value, max_score, is_exception);
CREATE INDEX IF NOT EXISTS vocal_ai_call_group_scores_group_call_idx
    ON vocal_ai_call_group_scores (group_id, call_id);
