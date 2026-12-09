-- Подбор резюме hh.ru через агента (change hr-resume-screening-agent): задачи отбора и оценки резюме.
-- Откат (ручной, вместе с предыдущей версией кода):
--   DROP TABLE recruiting_resume_evaluations;
--   DROP TABLE recruiting_screenings;
--   DROP SEQUENCE recruiting_screening_number_seq;
--   DELETE FROM schema_migrations WHERE name LIKE '062%';

CREATE SEQUENCE recruiting_screening_number_seq;

CREATE TABLE recruiting_screenings (
    id               UUID PRIMARY KEY,
    number           INTEGER NOT NULL UNIQUE,
    owner_id         UUID NOT NULL REFERENCES auth_users (id),
    session_id       UUID NOT NULL REFERENCES chat_session (id) ON DELETE CASCADE,
    plan             JSONB NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
    outcome_reason   TEXT NULL CHECK (outcome_reason IN ('target_reached', 'limit_reached', 'exhausted')),
    outcome_code     TEXT NULL CHECK (outcome_code IN ('hh_auth_lost', 'hh_daily_limit', 'sheet_access_lost', 'internal')),
    viewed           INTEGER NOT NULL DEFAULT 0 CHECK (viewed >= 0),
    evaluated        INTEGER NOT NULL DEFAULT 0 CHECK (evaluated >= 0),
    matched          INTEGER NOT NULL DEFAULT 0 CHECK (matched >= 0),
    written          INTEGER NOT NULL DEFAULT 0 CHECK (written >= 0),
    next_page        INTEGER NOT NULL DEFAULT 0 CHECK (next_page >= 0),
    cancel_requested BOOLEAN NOT NULL DEFAULT false,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at       TIMESTAMPTZ NULL,
    finished_at      TIMESTAMPTZ NULL
);

-- Одна активная задача на владельца.
CREATE UNIQUE INDEX recruiting_screenings_owner_active_idx
    ON recruiting_screenings (owner_id)
    WHERE status IN ('queued', 'running');

CREATE INDEX recruiting_screenings_owner_number_idx
    ON recruiting_screenings (owner_id, number DESC);

CREATE TABLE recruiting_resume_evaluations (
    screening_id  UUID NOT NULL REFERENCES recruiting_screenings (id) ON DELETE CASCADE,
    resume_id     TEXT NOT NULL,
    resume_url    TEXT NOT NULL,
    decision      TEXT NOT NULL CHECK (decision IN ('match', 'reject')),
    score         INTEGER NOT NULL CHECK (score BETWEEN 0 AND 10),
    summary       TEXT NOT NULL CHECK (char_length(summary) <= 500),
    unverifiable  JSONB NOT NULL DEFAULT '[]'::jsonb,
    evaluated_at  TIMESTAMPTZ NOT NULL,
    written_at    TIMESTAMPTZ NULL,
    UNIQUE (screening_id, resume_id)
);
