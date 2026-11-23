/**
 * Коды справочников каталога: копия seed миграции 048_catalog_dictionaries.sql.
 * Загрузчик проверяет план по этим кодам до записи, тест сверяет их с SQL-файлом.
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
