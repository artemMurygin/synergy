-- Личный отчёт качества звонков VocalAI для руководителей отделов (change vocal-ai-personal-quality-report):
-- отчёт отдела за дату (готовые части сообщения и состояние доставки в Telegram) и снимки сотрудников,
-- по которым строится база сравнения. Отчёт и сотрудники вставляются одной транзакцией.
-- Откат (ручной, вместе с предыдущей версией кода):
--   DROP TABLE vocal_ai_personal_report_employees;
--   DROP TABLE vocal_ai_personal_reports;
--   DELETE FROM schema_migrations WHERE name LIKE '063%';

CREATE TABLE vocal_ai_personal_reports (
    report_date     DATE NOT NULL,
    department_id   TEXT NOT NULL,
    department_name TEXT NOT NULL,
    head_user_id    UUID NOT NULL,
    report_month    DATE NOT NULL,
    period_from     TIMESTAMPTZ NOT NULL,
    period_to       TIMESTAMPTZ NOT NULL,
    day_from        TIMESTAMPTZ NOT NULL,
    day_to          TIMESTAMPTZ NOT NULL,
    parts           TEXT[] NOT NULL,
    sent_parts      INTEGER NOT NULL DEFAULT 0,
    message_ids     BIGINT[] NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
    failure_reason  TEXT NULL,
    reserved_at     TIMESTAMPTZ NULL,
    sent_at         TIMESTAMPTZ NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (report_date, department_id)
);

CREATE TABLE vocal_ai_personal_report_employees (
    report_date   DATE NOT NULL,
    department_id TEXT NOT NULL,
    employee_key  TEXT NOT NULL,
    full_name     TEXT NOT NULL,
    report_month  DATE NOT NULL,
    score         NUMERIC(5,1) NOT NULL,
    calls_period  INTEGER NOT NULL,
    calls_day     INTEGER NOT NULL,
    baseline_date DATE NULL,
    delta_tenths  INTEGER NULL,
    mistakes      JSONB NOT NULL DEFAULT '[]',
    phrasing      TEXT NOT NULL CHECK (phrasing IN ('llm', 'fallback', 'none')),
    PRIMARY KEY (report_date, department_id, employee_key),
    FOREIGN KEY (report_date, department_id)
        REFERENCES vocal_ai_personal_reports (report_date, department_id) ON DELETE CASCADE
);

CREATE INDEX vocal_ai_personal_report_employees_baseline_idx
    ON vocal_ai_personal_report_employees (employee_key, report_month, report_date DESC);
