-- Ежедневный отчёт качества звонков VocalAI (change vocal-ai-daily-quality-report): результат за дату
-- формирования (по МСК) и состояние его доставки в Telegram; строки отделов хранятся отдельной таблицей.
-- Откат (ручной, вместе с предыдущей версией кода):
--   DROP TABLE vocal_ai_quality_report_departments;
--   DROP TABLE vocal_ai_quality_reports;
--   DELETE FROM schema_migrations WHERE name LIKE '061%';

CREATE TABLE vocal_ai_quality_reports (
    report_date    DATE PRIMARY KEY,
    report_month   DATE NOT NULL,
    project_id     TEXT NOT NULL,
    period_from    TIMESTAMPTZ NOT NULL,
    period_to      TIMESTAMPTZ NOT NULL,
    company_score  NUMERIC(5,1) NOT NULL,
    calls          INTEGER NOT NULL,
    status         TEXT NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
    reserved_at    TIMESTAMPTZ NULL,
    sent_at        TIMESTAMPTZ NULL,
    message_id     BIGINT NULL,
    failure_reason TEXT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX vocal_ai_quality_reports_month_idx
    ON vocal_ai_quality_reports (report_month, report_date);

CREATE TABLE vocal_ai_quality_report_departments (
    report_date    DATE NOT NULL REFERENCES vocal_ai_quality_reports (report_date) ON DELETE CASCADE,
    department_key TEXT NOT NULL,
    label          TEXT NOT NULL,
    score          NUMERIC(5,1) NOT NULL,
    calls          INTEGER NOT NULL,
    PRIMARY KEY (report_date, department_key)
);
