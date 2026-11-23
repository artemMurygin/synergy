/** Группы форматов обучения для фильтра format_group (D7). Хранятся в коде, полнота проверяется тестом по seed 048. */
export const FORMAT_GROUP_CODES = ['distance', 'offline', 'part_time', 'evening_weekend'] as const;

export type FormatGroup = (typeof FORMAT_GROUP_CODES)[number];

/** Группа -> коды форм (study_formats.code). Одна форма может входить в несколько групп. */
export const FORMAT_GROUPS: Readonly<Record<FormatGroup, readonly string[]>> = {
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

/** Формы, которые явно не входят ни в одну группу. */
export const UNGROUPED_FORMATS: readonly string[] = [
    'tf',
    'course_family_attached',
    'course_family_unattached',
    'course_self_education',
];
