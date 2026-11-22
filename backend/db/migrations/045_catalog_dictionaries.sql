-- Справочники каталога программ и курсов: уровни, формы обучения, основания приёма, виды курсов, с начальными значениями.
-- Seed лежит в миграции, а не в db/seeds: он нужен и в проде (загрузчик связывает записи по code).
-- Откат: DROP TABLE course_kinds; DROP TABLE admission_bases; DROP TABLE study_formats; DROP TABLE program_levels;
CREATE TABLE program_levels (
    id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
);

CREATE TABLE study_formats (
    id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
);

CREATE TABLE admission_bases (
    id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
);

CREATE TABLE course_kinds (
    id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
);

INSERT INTO program_levels (code, name) VALUES
    ('АСП', 'Аспирантура'),
    ('БАК', 'Бакалавриат'),
    ('МАГ', 'Магистратура'),
    ('СПО', 'Среднее профессиональное образование'),
    ('СПЦ', 'Специалитет'),
    ('ОРД', 'Ординатура');

INSERT INTO admission_bases (code, name) VALUES
    ('grade9', '9 кл.'),
    ('grade11', '11 кл.'),
    ('spo', 'СПО'),
    ('vo', 'ВО');

INSERT INTO study_formats (code, name) VALUES
    ('pko', 'ПКО — программа классического обучения'),
    ('pko_online', 'ПКО онлайн'),
    ('pvo_full', 'ПВО очная — программа вечернего обучения'),
    ('pvo_mixed', 'ПВО очно-заочная'),
    ('pvd_full', 'ПВД очная — программа выходного дня'),
    ('pvd_mixed', 'ПВД очно-заочная'),
    ('distance', 'Очно-заочная (дистанционная) — ДО'),
    ('distance_tutor', 'Очно-заочная с поддержкой преподавателя (дистанционная)'),
    ('hybrid', 'Гибридная'),
    ('tf', 'Форма не указана (ТФ)'),
    ('pvdr', 'ПВДр — программа выходного дня с трудоустройством'),
    ('pzo', 'ПЗО — программа заочного обучения'),
    ('course_do', 'ДО'),
    ('course_do_self', 'ДО: самостоятельное изучение'),
    ('course_online', 'Онлайн'),
    ('course_online_recorded', 'Онлайн-обучение в записи'),
    ('course_online_live', 'Live-формат (прямые трансляции)'),
    ('course_online_3_modules', 'Онлайн + 3 очных модуля'),
    ('course_offline', 'Очно'),
    ('course_correspondence', 'Заочная'),
    ('course_non_academic_online', 'Неакадемический товар, онлайн'),
    ('course_family_attached', 'Семейная с прикреплением'),
    ('course_family_unattached', 'Семейная без прикрепления'),
    ('course_self_education', 'Самообразование');

INSERT INTO course_kinds (code, name) VALUES
    ('ПП', 'Профессиональная переподготовка'),
    ('ПК', 'Повышение квалификации'),
    ('ДПО', 'Дополнительное профессиональное образование'),
    ('MBA', 'MBA'),
    ('ПО', 'Профессиональное обучение'),
    ('ДО', 'ДО'),
    ('лагерь', 'Лагерь'),
    ('курс', 'Курс'),
    ('пакет', 'Пакет'),
    ('мастер-класс', 'Мастер-класс');
