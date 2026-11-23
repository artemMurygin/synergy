-- Вступительные испытания программ и внешние идентификаторы каталога. Design D2, D3 change programs-catalog-search-agent.
-- program_exams: текст испытания по (программа, база приёма, вид); база NULL — испытание не привязано к базе.
-- programs.source_id / courses.source_id: внешний ID из листа (ПРГ-NNNN / КРС-NNNN), UNIQUE, nullable.
-- Откат: DROP TABLE program_exams; ALTER TABLE programs DROP COLUMN source_id; ALTER TABLE courses DROP COLUMN source_id; DELETE FROM schema_migrations WHERE name LIKE '052%';
CREATE TABLE program_exams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id UUID NOT NULL REFERENCES programs (id) ON DELETE CASCADE,
    admission_base_id SMALLINT REFERENCES admission_bases (id),
    kind TEXT NOT NULL CHECK (kind IN ('required', 'choice', 'all', 'audition')),
    text TEXT NOT NULL CHECK (btrim(text) <> ''),
    UNIQUE NULLS NOT DISTINCT (program_id, admission_base_id, kind)
);

CREATE INDEX program_exams_program_id_idx ON program_exams (program_id);

ALTER TABLE programs ADD COLUMN source_id TEXT UNIQUE;
ALTER TABLE courses ADD COLUMN source_id TEXT UNIQUE;
