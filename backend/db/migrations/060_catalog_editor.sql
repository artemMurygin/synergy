-- Редактор каталога: версии и отметки правок сущностей каталога, право catalog.edit для роли admin.
-- Нет строки в catalog_editor_marks = версия 1. FK на таблицы каталога нет: удалённая сущность оставляет строку is_deleted.
-- Откат (ручной, вместе с предыдущей версией кода):
--   DROP TABLE catalog_editor_marks;
--   DELETE FROM auth_role_permissions WHERE permission = 'catalog.edit';
--   DELETE FROM schema_migrations WHERE name = '060_catalog_editor.sql';

CREATE TABLE catalog_editor_marks (
    entity_type text NOT NULL CHECK (entity_type IN (
        'program', 'course', 'organisation', 'qualification_project',
        'program_level', 'study_format', 'admission_base', 'course_kind'
    )),
    entity_key  text NOT NULL,
    version     integer NOT NULL CHECK (version >= 2),
    updated_at  timestamptz NOT NULL,
    updated_by  uuid REFERENCES auth_users (id) ON DELETE SET NULL,
    is_deleted  boolean NOT NULL DEFAULT false,
    PRIMARY KEY (entity_type, entity_key)
);

INSERT INTO auth_role_permissions (role_id, permission, scope)
SELECT id, 'catalog.edit', NULL FROM auth_roles WHERE system_key = 'admin';
