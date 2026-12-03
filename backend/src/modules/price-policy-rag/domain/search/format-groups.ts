/**
 * Группы форм обучения для фильтра format_group (D7). Коды групп фиксированы,
 * состав групп (какие формы входят) хранится в БД: study_format_groups.
 */
export const FORMAT_GROUP_CODES = ['distance', 'offline', 'part_time', 'evening_weekend'] as const;

export type FormatGroup = (typeof FORMAT_GROUP_CODES)[number];

/** Группа -> коды форм (study_formats.code). Одна форма может входить в несколько групп. */
export type FormatGroups = Readonly<Record<FormatGroup, readonly string[]>>;
