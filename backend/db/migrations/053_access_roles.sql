-- Роли доступа: справочник ролей, их права, назначения по role_id, начальник сотрудника.
-- Системные роли (admin, developer, employee) сидятся с фиксированными UUID; system_key уникален.
-- Существующие назначения 'admin'/'developer' переносятся бэкфиллом без потерь; колонка role удаляется.
-- Права ролей хранятся без CHECK по каталогу: допустимость проверяет домен.
-- Откат (ручной, вместе с предыдущей версией кода):
--   ALTER TABLE auth_user_roles ADD COLUMN role TEXT;
--   UPDATE auth_user_roles ur SET role = r.system_key FROM auth_roles r WHERE r.id = ur.role_id;
--   DELETE FROM auth_user_roles WHERE role IS NULL OR role NOT IN ('developer', 'admin');
--   ALTER TABLE auth_user_roles ALTER COLUMN role SET NOT NULL;
--   ALTER TABLE auth_user_roles DROP CONSTRAINT auth_user_roles_pkey;
--   ALTER TABLE auth_user_roles DROP COLUMN role_id;
--   ALTER TABLE auth_user_roles ADD PRIMARY KEY (user_id, role);
--   ALTER TABLE auth_user_roles ADD CONSTRAINT auth_user_roles_role_check CHECK (role IN ('developer', 'admin'));
--   DROP INDEX auth_user_profiles_manager_idx;
--   ALTER TABLE auth_user_profiles DROP COLUMN manager_id;
--   DROP TABLE auth_role_permissions;
--   DROP TABLE auth_roles;

CREATE TABLE auth_roles (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  name_key TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  system_key TEXT CHECK (system_key IN ('admin', 'developer', 'employee')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX auth_roles_name_key_idx ON auth_roles (name_key);
CREATE UNIQUE INDEX auth_roles_system_key_idx ON auth_roles (system_key) WHERE system_key IS NOT NULL;

CREATE TABLE auth_role_permissions (
  role_id UUID NOT NULL REFERENCES auth_roles (id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  scope TEXT,
  PRIMARY KEY (role_id, permission)
);

INSERT INTO auth_roles (id, name, name_key, description, system_key) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Администратор', 'администратор',
   'Полный доступ ко всем возможностям, не редактируется', 'admin'),
  ('00000000-0000-4000-8000-000000000002', 'Разработчик', 'разработчик',
   'Права сотрудника и разбор обращений портала', 'developer'),
  ('00000000-0000-4000-8000-000000000003', 'Сотрудник', 'сотрудник',
   'Базовая роль каждого активного сотрудника', 'employee');

INSERT INTO auth_role_permissions (role_id, permission, scope)
SELECT r.id, p.permission, p.scope
FROM auth_roles r
JOIN (VALUES
  ('admin', 'tasks.read', 'all'),
  ('admin', 'tasks.update', 'all'),
  ('admin', 'tasks.delete', 'all'),
  ('admin', 'tasks.create', NULL),
  ('admin', 'transcripts.read', 'all'),
  ('admin', 'transcripts.update', 'all'),
  ('developer', 'tasks.read', 'own'),
  ('developer', 'tasks.update', 'own'),
  ('developer', 'tasks.delete', 'own'),
  ('developer', 'tasks.create', NULL),
  ('developer', 'transcripts.read', 'own'),
  ('developer', 'transcripts.update', 'own'),
  ('employee', 'tasks.read', 'own'),
  ('employee', 'tasks.update', 'own'),
  ('employee', 'tasks.delete', 'own'),
  ('employee', 'tasks.create', NULL),
  ('employee', 'transcripts.read', 'own'),
  ('employee', 'transcripts.update', 'own')
) AS p (system_key, permission, scope) ON p.system_key = r.system_key;

-- Назначения: role -> role_id.
ALTER TABLE auth_user_roles ADD COLUMN role_id UUID REFERENCES auth_roles (id) ON DELETE RESTRICT;
UPDATE auth_user_roles ur SET role_id = r.id FROM auth_roles r WHERE r.system_key = ur.role;
ALTER TABLE auth_user_roles ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE auth_user_roles DROP CONSTRAINT auth_user_roles_pkey;
ALTER TABLE auth_user_roles DROP COLUMN role;
ALTER TABLE auth_user_roles ADD PRIMARY KEY (user_id, role_id);
CREATE INDEX auth_user_roles_role_idx ON auth_user_roles (role_id);

-- Начальник сотрудника: самоссылка профиля на пользователя; увольнение и удаление обнуляют ссылку.
ALTER TABLE auth_user_profiles
  ADD COLUMN manager_id UUID REFERENCES auth_users (id) ON DELETE SET NULL;
CREATE INDEX auth_user_profiles_manager_idx ON auth_user_profiles (manager_id);
