-- Полная синхронизация звонков VocalAI (change vocal-ai-full-call-sync): справочники,
-- расширенная карточка звонка, оценки по ID метрик/значений тегов/типов саммари, детализация.
-- Дочерние таблицы формата 040 пересоздаются (старые строки удаляются, данные перевыгружаются
-- синхронизацией: сброс курсоров ниже). Сами звонки (vocal_ai_calls) сохраняются.
--
-- Откат (выполнить вручную; после него старая синхронизация перевыгрузит данные в формате 040):
--   DROP TABLE vocal_ai_call_group_scores;
--   DROP TABLE vocal_ai_call_summaries;
--   DROP TABLE vocal_ai_call_tags;
--   DROP TABLE vocal_ai_call_metric_scores;
--   DELETE FROM vocal_ai_call_transcript_lines;
--   ALTER TABLE vocal_ai_call_transcript_lines DROP COLUMN line_id;
--   DROP INDEX vocal_ai_calls_pending_detail_idx; DROP INDEX vocal_ai_calls_manager_external_idx;
--   ALTER TABLE vocal_ai_calls DROP CONSTRAINT vocal_ai_calls_project_fk;
--   ALTER TABLE vocal_ai_calls DROP COLUMN manager_external_id, DROP COLUMN mark,
--     DROP COLUMN space_id, DROP COLUMN connection_title, DROP COLUMN file_id,
--     DROP COLUMN file_name, DROP COLUMN file_extension, DROP COLUMN file_size_kb,
--     DROP COLUMN file_is_deleted, DROP COLUMN manager_speech_speed,
--     DROP COLUMN manager_speech_part, DROP COLUMN client_speech_speed,
--     DROP COLUMN client_speech_part, DROP COLUMN emotions, DROP COLUMN is_transcription,
--     DROP COLUMN is_scored, DROP COLUMN transcription_failed_attempts, DROP COLUMN field1,
--     DROP COLUMN field2, DROP COLUMN field3, DROP COLUMN field4, DROP COLUMN field5,
--     DROP COLUMN field6, DROP COLUMN field_ai, DROP COLUMN additional_fields,
--     DROP COLUMN call_metadata, DROP COLUMN detail_synced_at, DROP COLUMN detail_version;
--   ALTER TABLE vocal_ai_projects DROP COLUMN space_id, DROP COLUMN description,
--     DROP COLUMN total_calls, DROP COLUMN is_checklist_active, DROP COLUMN connection_id,
--     DROP COLUMN connection_title, DROP COLUMN connection_field1_title,
--     DROP COLUMN connection_field2_title, DROP COLUMN connection_field3_title,
--     DROP COLUMN connection_field4_title, DROP COLUMN connection_field5_title,
--     DROP COLUMN connection_field6_title, DROP COLUMN connection_field_ai_title,
--     DROP COLUMN min_metric_score, DROP COLUMN max_metric_score, DROP COLUMN problem_call_mode,
--     DROP COLUMN problem_call_threshold, DROP COLUMN problem_call_unit,
--     DROP COLUMN is_active, DROP COLUMN reference_synced_at;
--   DROP TABLE vocal_ai_summary_types; DROP TABLE vocal_ai_tag_values; DROP TABLE vocal_ai_tags;
--   DROP TABLE vocal_ai_metric_grades; DROP TABLE vocal_ai_metrics;
--   DROP TABLE vocal_ai_metric_groups; DROP TABLE vocal_ai_spaces; DROP TABLE vocal_ai_campaigns;
--   -- затем создать дочерние таблицы в формате 040_vocal_ai_calls.sql
--   --   (metric_scores, tags, summaries) и выполнить:
--   UPDATE vocal_ai_projects SET last_synced_at = NULL;
--   DELETE FROM schema_migrations WHERE name = '042_vocal_ai_full_call_sync.sql';

-- Справочники

CREATE TABLE vocal_ai_campaigns (
    campaign_id BIGINT PRIMARY KEY,
    title       TEXT NOT NULL,
    synced_at   TIMESTAMPTZ NULL
);

CREATE TABLE vocal_ai_spaces (
    space_id    BIGINT PRIMARY KEY,
    campaign_id BIGINT NOT NULL REFERENCES vocal_ai_campaigns (campaign_id),
    title       TEXT NOT NULL,
    description TEXT NULL,
    created_at  TIMESTAMPTZ NULL,
    is_active   BOOLEAN NOT NULL DEFAULT true,
    synced_at   TIMESTAMPTZ NULL
);

CREATE INDEX vocal_ai_spaces_campaign_idx ON vocal_ai_spaces (campaign_id);

ALTER TABLE vocal_ai_projects
    ADD COLUMN space_id                  BIGINT NULL REFERENCES vocal_ai_spaces (space_id),
    ADD COLUMN description               TEXT NULL,
    ADD COLUMN total_calls               INTEGER NULL,
    ADD COLUMN is_checklist_active       BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN connection_id             BIGINT NULL,
    ADD COLUMN connection_title         TEXT NULL,
    ADD COLUMN connection_field1_title   TEXT NULL,
    ADD COLUMN connection_field2_title   TEXT NULL,
    ADD COLUMN connection_field3_title   TEXT NULL,
    ADD COLUMN connection_field4_title   TEXT NULL,
    ADD COLUMN connection_field5_title   TEXT NULL,
    ADD COLUMN connection_field6_title   TEXT NULL,
    ADD COLUMN connection_field_ai_title TEXT NULL,
    ADD COLUMN min_metric_score          DOUBLE PRECISION NULL,
    ADD COLUMN max_metric_score          DOUBLE PRECISION NULL,
    ADD COLUMN problem_call_mode         TEXT NULL,
    ADD COLUMN problem_call_threshold    DOUBLE PRECISION NULL,
    ADD COLUMN problem_call_unit         TEXT NULL,
    ADD COLUMN is_active                 BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN reference_synced_at       TIMESTAMPTZ NULL;

CREATE INDEX vocal_ai_projects_space_idx ON vocal_ai_projects (space_id);

CREATE TABLE vocal_ai_metric_groups (
    group_id   BIGINT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES vocal_ai_projects (project_id),
    name       TEXT NOT NULL,
    color      TEXT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX vocal_ai_metric_groups_project_idx ON vocal_ai_metric_groups (project_id);

CREATE TABLE vocal_ai_metrics (
    metric_id                 BIGINT PRIMARY KEY,
    project_id                TEXT NOT NULL REFERENCES vocal_ai_projects (project_id),
    group_id                  BIGINT NULL REFERENCES vocal_ai_metric_groups (group_id),
    title                     TEXT NOT NULL,
    description               TEXT NULL,
    examples                  TEXT NULL,
    recommendations_prompt    TEXT NULL,
    exceptions                TEXT NULL,
    color                     TEXT NULL,
    min_score                 DOUBLE PRECISION NULL,
    max_score                 DOUBLE PRECISION NULL,
    is_sum_score              BOOLEAN NOT NULL DEFAULT false,
    is_recommendations_active BOOLEAN NOT NULL DEFAULT false,
    is_active                 BOOLEAN NOT NULL DEFAULT true,
    created_at                TIMESTAMPTZ NULL
);

CREATE INDEX vocal_ai_metrics_project_idx ON vocal_ai_metrics (project_id);
CREATE INDEX vocal_ai_metrics_group_idx ON vocal_ai_metrics (group_id);

CREATE TABLE vocal_ai_metric_grades (
    metric_id   BIGINT NOT NULL REFERENCES vocal_ai_metrics (metric_id) ON DELETE CASCADE,
    value       DOUBLE PRECISION NOT NULL,
    description TEXT NULL,
    PRIMARY KEY (metric_id, value)
);

CREATE TABLE vocal_ai_tags (
    tag_id                 BIGINT PRIMARY KEY,
    project_id             TEXT NOT NULL REFERENCES vocal_ai_projects (project_id),
    title                  TEXT NOT NULL,
    type                   TEXT NULL,
    prompt                 TEXT NULL,
    is_active              BOOLEAN NOT NULL DEFAULT true,
    is_visible_to_manager  BOOLEAN NOT NULL DEFAULT false,
    created_at             TIMESTAMPTZ NULL,
    updated_at             TIMESTAMPTZ NULL
);

CREATE INDEX vocal_ai_tags_project_idx ON vocal_ai_tags (project_id);

CREATE TABLE vocal_ai_tag_values (
    tag_value_id BIGINT PRIMARY KEY,
    tag_id       BIGINT NOT NULL REFERENCES vocal_ai_tags (tag_id) ON DELETE CASCADE,
    value        TEXT NOT NULL,
    description  TEXT NULL,
    color        TEXT NULL,
    position     INTEGER NULL,
    is_active    BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX vocal_ai_tag_values_tag_idx ON vocal_ai_tag_values (tag_id);

CREATE TABLE vocal_ai_summary_types (
    summary_type_id BIGINT PRIMARY KEY,
    project_id      TEXT NULL REFERENCES vocal_ai_projects (project_id),
    title           TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT true
);

-- Звонок

ALTER TABLE vocal_ai_calls
    ADD COLUMN manager_external_id          TEXT NULL,
    ADD COLUMN mark                         DOUBLE PRECISION NULL,
    ADD COLUMN space_id                     BIGINT NULL,
    ADD COLUMN connection_title             TEXT NULL,
    ADD COLUMN file_id                      BIGINT NULL,
    ADD COLUMN file_name                    TEXT NULL,
    ADD COLUMN file_extension               TEXT NULL,
    ADD COLUMN file_size_kb                 DOUBLE PRECISION NULL,
    ADD COLUMN file_is_deleted              BOOLEAN NULL,
    ADD COLUMN manager_speech_speed         NUMERIC NULL,
    ADD COLUMN manager_speech_part          NUMERIC NULL,
    ADD COLUMN client_speech_speed          NUMERIC NULL,
    ADD COLUMN client_speech_part           NUMERIC NULL,
    ADD COLUMN emotions                     JSONB NULL,
    ADD COLUMN is_transcription             BOOLEAN NULL,
    ADD COLUMN is_scored                    BOOLEAN NULL,
    ADD COLUMN transcription_failed_attempts INTEGER NULL,
    ADD COLUMN field1                       TEXT NULL,
    ADD COLUMN field2                       TEXT NULL,
    ADD COLUMN field3                       TEXT NULL,
    ADD COLUMN field4                       TEXT NULL,
    ADD COLUMN field5                       TEXT NULL,
    ADD COLUMN field6                       TEXT NULL,
    ADD COLUMN field_ai                     TEXT NULL,
    ADD COLUMN additional_fields            JSONB NULL,
    ADD COLUMN call_metadata                JSONB NULL,
    ADD COLUMN detail_synced_at             TIMESTAMPTZ NULL,
    ADD COLUMN detail_version               TEXT NULL;

-- Проекты, на которые ссылаются звонки, но которых нет в vocal_ai_projects (в 040 FK не было).
INSERT INTO vocal_ai_projects (project_id, title)
SELECT DISTINCT project_id, project_id FROM vocal_ai_calls
ON CONFLICT (project_id) DO NOTHING;

ALTER TABLE vocal_ai_calls
    ADD CONSTRAINT vocal_ai_calls_project_fk
    FOREIGN KEY (project_id) REFERENCES vocal_ai_projects (project_id);

CREATE INDEX vocal_ai_calls_pending_detail_idx
    ON vocal_ai_calls (project_id) WHERE detail_synced_at IS NULL;
CREATE INDEX vocal_ai_calls_manager_external_idx ON vocal_ai_calls (manager_external_id);

-- Дочерние таблицы: пересоздание (старые строки не переносятся, перевыгрузка)

DROP TABLE vocal_ai_call_metric_scores;
DROP TABLE vocal_ai_call_tags;
DROP TABLE vocal_ai_call_summaries;

CREATE TABLE vocal_ai_call_metric_scores (
    call_id         BIGINT NOT NULL REFERENCES vocal_ai_calls (call_id) ON DELETE CASCADE,
    metric_id       BIGINT NOT NULL REFERENCES vocal_ai_metrics (metric_id),
    metric_group_id BIGINT NULL,
    score_value     DOUBLE PRECISION NOT NULL,
    max_score       DOUBLE PRECISION NOT NULL,
    is_sum_score    BOOLEAN NOT NULL DEFAULT false,
    reason          TEXT NULL,
    recommendations TEXT NULL,
    is_exception    BOOLEAN NOT NULL DEFAULT false,
    citations       BIGINT[] NOT NULL DEFAULT '{}',
    edited_by       TEXT NULL,
    edited_at       TIMESTAMPTZ NULL,
    PRIMARY KEY (call_id, metric_id)
);

CREATE INDEX vocal_ai_call_metric_scores_metric_idx ON vocal_ai_call_metric_scores (metric_id);

CREATE TABLE vocal_ai_call_group_scores (
    call_id       BIGINT NOT NULL REFERENCES vocal_ai_calls (call_id) ON DELETE CASCADE,
    group_id      BIGINT NOT NULL REFERENCES vocal_ai_metric_groups (group_id),
    score_sum     DOUBLE PRECISION NOT NULL,
    score_sum_max DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (call_id, group_id)
);

CREATE TABLE vocal_ai_call_tags (
    call_id      BIGINT NOT NULL REFERENCES vocal_ai_calls (call_id) ON DELETE CASCADE,
    tag_value_id BIGINT NOT NULL REFERENCES vocal_ai_tag_values (tag_value_id),
    PRIMARY KEY (call_id, tag_value_id)
);

CREATE INDEX vocal_ai_call_tags_tag_value_idx ON vocal_ai_call_tags (tag_value_id);

CREATE TABLE vocal_ai_call_summaries (
    call_id         BIGINT NOT NULL REFERENCES vocal_ai_calls (call_id) ON DELETE CASCADE,
    summary_type_id BIGINT NOT NULL REFERENCES vocal_ai_summary_types (summary_type_id),
    summary_text    TEXT NOT NULL,
    PRIMARY KEY (call_id, summary_type_id)
);

-- Транскрипция: без line_id строки непригодны (на них ссылаются citations), удаляем и перевыгружаем.
DELETE FROM vocal_ai_call_transcript_lines;
ALTER TABLE vocal_ai_call_transcript_lines
    ADD COLUMN line_id BIGINT NOT NULL UNIQUE;

-- Курсоры: полная перевыгрузка в новом формате.
UPDATE vocal_ai_projects SET last_synced_at = NULL, reference_synced_at = NULL;
