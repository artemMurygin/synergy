-- Иерархия отделов: необязательный родительский отдел. Имя уникально среди отделов одного
-- родителя (без учёта регистра), поэтому «Отдел продаж 1» может быть в разных колл-центрах.
-- Удалить отдел с дочерними нельзя (ON DELETE RESTRICT).
-- Откат (сначала убедиться, что имена уникальны глобально):
--   DROP INDEX auth_departments_parent_name_lower_idx;
--   DROP INDEX auth_departments_parent_idx;
--   ALTER TABLE auth_departments DROP COLUMN parent_id;
--   CREATE UNIQUE INDEX auth_departments_name_lower_idx ON auth_departments (lower(name));
ALTER TABLE auth_departments
  ADD COLUMN parent_id TEXT REFERENCES auth_departments (id) ON DELETE RESTRICT,
  ADD CONSTRAINT auth_departments_parent_not_self CHECK (parent_id <> id);

DROP INDEX auth_departments_name_lower_idx;
CREATE UNIQUE INDEX auth_departments_parent_name_lower_idx
  ON auth_departments (COALESCE(parent_id, ''), lower(name));
CREATE INDEX auth_departments_parent_idx ON auth_departments (parent_id) WHERE parent_id IS NOT NULL;
