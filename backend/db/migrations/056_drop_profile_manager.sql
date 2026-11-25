-- Начальник сотрудника вычисляется по иерархии отделов (auth_departments.parent_id и
-- head_user_id), прямой связи «сотрудник -> начальник» больше нет.
-- Откат (данные не восстанавливаются, колонка вернётся пустой; руководство уволенных, снятое
-- последним шагом, не возвращается):
--   ALTER TABLE auth_user_profiles
--     ADD COLUMN manager_id UUID REFERENCES auth_users (id) ON DELETE SET NULL;
--   CREATE INDEX auth_user_profiles_manager_idx ON auth_user_profiles (manager_id);
DROP INDEX auth_user_profiles_manager_idx;
ALTER TABLE auth_user_profiles DROP COLUMN manager_id;
-- Руководство уволенных, снятое не было (раньше увольнение head_user_id не трогало): снимаем,
-- иначе начальником окажется уволенный.
UPDATE auth_departments SET head_user_id = NULL
WHERE head_user_id IN (SELECT id FROM auth_users WHERE NOT is_active);
