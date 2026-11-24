-- Проверки итогового сочинения для synergy.ru: статус, извлечённый текст и результат (jsonb).
-- Исходный файл не хранится, только текст. Срок хранения задаёт expires_at.
-- Откат: DROP TABLE synergy_essay_checks; DELETE FROM schema_migrations WHERE name LIKE '054%';

CREATE TABLE synergy_essay_checks (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'done', 'failed')),
  topic TEXT NOT NULL,
  essay_text TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('text', 'docx', 'pdf')),
  word_count INTEGER NOT NULL,
  result JSONB,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX synergy_essay_checks_expires_at_idx ON synergy_essay_checks (expires_at);
CREATE INDEX synergy_essay_checks_status_created_at_idx ON synergy_essay_checks (status, created_at);
