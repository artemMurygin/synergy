import type { FormatGroup } from './search/format-groups';

/**
 * Начальные значения справочников каталога: копия seed миграций 048 (коды, названия) и 059 (порядок, группы форм).
 * Нужны загрузчику в `--dry-run` и тестам; рабочий источник - БД (CatalogDictionaryReader).
 * Тесты сверяют константы с SQL-файлами миграций.
 */
export const CATALOG_DICTIONARY_CODES = {
    programLevels: ['АСП', 'БАК', 'МАГ', 'СПО', 'СПЦ', 'ОРД'],
    admissionBases: ['grade9', 'grade11', 'spo', 'vo'],
    studyFormats: [
        'pko',
        'pko_online',
        'pvo_full',
        'pvo_mixed',
        'pvd_full',
        'pvd_mixed',
        'distance',
        'distance_tutor',
        'hybrid',
        'tf',
        'pvdr',
        'pzo',
        'course_do',
        'course_do_self',
        'course_online',
        'course_online_recorded',
        'course_online_live',
        'course_online_3_modules',
        'course_offline',
        'course_correspondence',
        'course_non_academic_online',
        'course_family_attached',
        'course_family_unattached',
        'course_self_education',
    ],
    courseKinds: ['ПП', 'ПК', 'ДПО', 'MBA', 'ПО', 'ДО', 'лагерь', 'курс', 'пакет', 'мастер-класс'],
} as const;

/** Названия значений (порядок ключей = порядок seed = sort_order). */
export const PROGRAM_LEVEL_SEED_NAMES: Readonly<Record<string, string>> = {
    АСП: 'Аспирантура',
    БАК: 'Бакалавриат',
    МАГ: 'Магистратура',
    СПО: 'Среднее профессиональное образование',
    СПЦ: 'Специалитет',
    ОРД: 'Ординатура',
};

export const ADMISSION_BASE_SEED_NAMES: Readonly<Record<string, string>> = {
    grade9: '9 кл.',
    grade11: '11 кл.',
    spo: 'СПО',
    vo: 'ВО',
};

export const STUDY_FORMAT_SEED_NAMES: Readonly<Record<string, string>> = {
    pko: 'ПКО — программа классического обучения',
    pko_online: 'ПКО онлайн',
    pvo_full: 'ПВО очная — программа вечернего обучения',
    pvo_mixed: 'ПВО очно-заочная',
    pvd_full: 'ПВД очная — программа выходного дня',
    pvd_mixed: 'ПВД очно-заочная',
    distance: 'Очно-заочная (дистанционная) — ДО',
    distance_tutor: 'Очно-заочная с поддержкой преподавателя (дистанционная)',
    hybrid: 'Гибридная',
    tf: 'Форма не указана (ТФ)',
    pvdr: 'ПВДр — программа выходного дня с трудоустройством',
    pzo: 'ПЗО — программа заочного обучения',
    course_do: 'ДО',
    course_do_self: 'ДО: самостоятельное изучение',
    course_online: 'Онлайн',
    course_online_recorded: 'Онлайн-обучение в записи',
    course_online_live: 'Live-формат (прямые трансляции)',
    course_online_3_modules: 'Онлайн + 3 очных модуля',
    course_offline: 'Очно',
    course_correspondence: 'Заочная',
    course_non_academic_online: 'Неакадемический товар, онлайн',
    course_family_attached: 'Семейная с прикреплением',
    course_family_unattached: 'Семейная без прикрепления',
    course_self_education: 'Самообразование',
};

export const COURSE_KIND_SEED_NAMES: Readonly<Record<string, string>> = {
    ПП: 'Профессиональная переподготовка',
    ПК: 'Повышение квалификации',
    ДПО: 'Дополнительное профессиональное образование',
    MBA: 'MBA',
    ПО: 'Профессиональное обучение',
    ДО: 'ДО',
    лагерь: 'Лагерь',
    курс: 'Курс',
    пакет: 'Пакет',
    'мастер-класс': 'Мастер-класс',
};

/** Группа -> коды форм (study_formats.code); форма может входить в несколько групп, `tf` и семейные формы - ни в одну. */
export const STUDY_FORMAT_GROUPS_SEED: Readonly<Record<FormatGroup, readonly string[]>> = {
    distance: [
        'distance',
        'distance_tutor',
        'pko_online',
        'course_do',
        'course_do_self',
        'course_online',
        'course_online_recorded',
        'course_online_live',
        'course_non_academic_online',
    ],
    offline: ['pko', 'pvo_full', 'pvd_full', 'course_offline'],
    part_time: [
        'pvo_mixed',
        'pvd_mixed',
        'pvdr',
        'pzo',
        'hybrid',
        'course_online_3_modules',
        'course_correspondence',
    ],
    evening_weekend: ['pvo_full', 'pvo_mixed', 'pvd_full', 'pvd_mixed', 'pvdr'],
};
