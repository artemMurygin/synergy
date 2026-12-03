-- Справочники каталога становятся редактируемыми (change catalog-editor, D12): порядок значений и группы форм обучения
-- переезжают из констант кода в БД. Названия выравниваются к значениям seed, чтобы content_hash поисковых документов не менялся.
-- Откат: DROP TABLE study_format_groups; ALTER TABLE program_levels DROP COLUMN sort_order;
--   ALTER TABLE study_formats DROP COLUMN sort_order; ALTER TABLE admission_bases DROP COLUMN sort_order;
--   ALTER TABLE course_kinds DROP COLUMN sort_order; DELETE FROM schema_migrations WHERE name = '059_catalog_dictionaries_editable.sql';
ALTER TABLE program_levels ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE study_formats ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE admission_bases ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE course_kinds ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

UPDATE program_levels AS d SET name = v.name, sort_order = v.sort_order FROM (VALUES
    ('АСП', 'Аспирантура', 1),
    ('БАК', 'Бакалавриат', 2),
    ('МАГ', 'Магистратура', 3),
    ('СПО', 'Среднее профессиональное образование', 4),
    ('СПЦ', 'Специалитет', 5),
    ('ОРД', 'Ординатура', 6)
) AS v(code, name, sort_order) WHERE d.code = v.code;

UPDATE admission_bases AS d SET name = v.name, sort_order = v.sort_order FROM (VALUES
    ('grade9', '9 кл.', 1),
    ('grade11', '11 кл.', 2),
    ('spo', 'СПО', 3),
    ('vo', 'ВО', 4)
) AS v(code, name, sort_order) WHERE d.code = v.code;

UPDATE study_formats AS d SET name = v.name, sort_order = v.sort_order FROM (VALUES
    ('pko', 'ПКО — программа классического обучения', 1),
    ('pko_online', 'ПКО онлайн', 2),
    ('pvo_full', 'ПВО очная — программа вечернего обучения', 3),
    ('pvo_mixed', 'ПВО очно-заочная', 4),
    ('pvd_full', 'ПВД очная — программа выходного дня', 5),
    ('pvd_mixed', 'ПВД очно-заочная', 6),
    ('distance', 'Очно-заочная (дистанционная) — ДО', 7),
    ('distance_tutor', 'Очно-заочная с поддержкой преподавателя (дистанционная)', 8),
    ('hybrid', 'Гибридная', 9),
    ('tf', 'Форма не указана (ТФ)', 10),
    ('pvdr', 'ПВДр — программа выходного дня с трудоустройством', 11),
    ('pzo', 'ПЗО — программа заочного обучения', 12),
    ('course_do', 'ДО', 13),
    ('course_do_self', 'ДО: самостоятельное изучение', 14),
    ('course_online', 'Онлайн', 15),
    ('course_online_recorded', 'Онлайн-обучение в записи', 16),
    ('course_online_live', 'Live-формат (прямые трансляции)', 17),
    ('course_online_3_modules', 'Онлайн + 3 очных модуля', 18),
    ('course_offline', 'Очно', 19),
    ('course_correspondence', 'Заочная', 20),
    ('course_non_academic_online', 'Неакадемический товар, онлайн', 21),
    ('course_family_attached', 'Семейная с прикреплением', 22),
    ('course_family_unattached', 'Семейная без прикрепления', 23),
    ('course_self_education', 'Самообразование', 24)
) AS v(code, name, sort_order) WHERE d.code = v.code;

UPDATE course_kinds AS d SET name = v.name, sort_order = v.sort_order FROM (VALUES
    ('ПП', 'Профессиональная переподготовка', 1),
    ('ПК', 'Повышение квалификации', 2),
    ('ДПО', 'Дополнительное профессиональное образование', 3),
    ('MBA', 'MBA', 4),
    ('ПО', 'Профессиональное обучение', 5),
    ('ДО', 'ДО', 6),
    ('лагерь', 'Лагерь', 7),
    ('курс', 'Курс', 8),
    ('пакет', 'Пакет', 9),
    ('мастер-класс', 'Мастер-класс', 10)
) AS v(code, name, sort_order) WHERE d.code = v.code;

CREATE TABLE IF NOT EXISTS study_format_groups (
    study_format_id SMALLINT NOT NULL REFERENCES study_formats (id) ON DELETE CASCADE,
    group_code TEXT NOT NULL CHECK (group_code IN ('distance', 'offline', 'part_time', 'evening_weekend')),
    PRIMARY KEY (study_format_id, group_code)
);

INSERT INTO study_format_groups (study_format_id, group_code)
SELECT f.id, g.group_code
FROM (VALUES
    ('distance', 'distance'), ('distance_tutor', 'distance'), ('pko_online', 'distance'), ('course_do', 'distance'),
    ('course_do_self', 'distance'), ('course_online', 'distance'), ('course_online_recorded', 'distance'),
    ('course_online_live', 'distance'), ('course_non_academic_online', 'distance'),
    ('pko', 'offline'), ('pvo_full', 'offline'), ('pvd_full', 'offline'), ('course_offline', 'offline'),
    ('pvo_mixed', 'part_time'), ('pvd_mixed', 'part_time'), ('pvdr', 'part_time'), ('pzo', 'part_time'),
    ('hybrid', 'part_time'), ('course_online_3_modules', 'part_time'), ('course_correspondence', 'part_time'),
    ('pvo_full', 'evening_weekend'), ('pvo_mixed', 'evening_weekend'), ('pvd_full', 'evening_weekend'),
    ('pvd_mixed', 'evening_weekend'), ('pvdr', 'evening_weekend')
) AS g(code, group_code)
JOIN study_formats f ON f.code = g.code
ON CONFLICT DO NOTHING;
