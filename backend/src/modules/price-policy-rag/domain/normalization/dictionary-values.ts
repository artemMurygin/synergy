import { normalizeEmpty } from './empty-value';

export type DictionaryMatch = { readonly code: string } | { readonly unknown: string };
export type CourseFormatMatch =
    { readonly codes: readonly string[]; readonly note?: string } | { readonly unknown: string };

function matchCode(
    raw: string,
    codes: readonly string[],
    aliases: ReadonlyMap<string, string> = new Map(),
): DictionaryMatch | null {
    const value = normalizeEmpty(raw);
    if (value === null) return null;
    const lower = value.toLowerCase();
    const alias = aliases.get(lower);
    if (alias !== undefined) return { code: alias };
    const found = codes.find((code) => code.toLowerCase() === lower);
    return found === undefined ? { unknown: value } : { code: found };
}

/** N4: уровень программы -> program_levels.code. */
export function mapProgramLevel(raw: string, codes: readonly string[]): DictionaryMatch | null {
    return matchCode(raw, codes);
}

/** N7: вид курса -> course_kinds.code, кириллическое МВА -> MBA. */
export function mapCourseKind(raw: string, codes: readonly string[]): DictionaryMatch | null {
    const match = matchCode(raw, codes, new Map([['мва', 'MBA']]));
    // алиас допустим, только если целевое значение есть в справочнике
    return match !== null && 'code' in match && !codes.includes(match.code)
        ? { unknown: normalizeEmpty(raw) ?? raw }
        : match;
}

interface FormatRule {
    readonly codes: readonly string[];
    /** Строка описательная: исходный текст уходит в notes варианта. */
    readonly note?: true;
}

const SELF_STUDY_TEXT =
    'Самостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы';

function formatKey(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** N8: таблица field-mapping.md «Формы обучения курсов» (19 строк источника). */
const COURSE_FORMAT_ROWS: readonly (readonly [string, FormatRule])[] = [
    ['ДО: самостоятельное изучение', { codes: ['course_do_self'] }],
    ['ДО: Самостоятельное изучение', { codes: ['course_do_self'] }],
    [
        `Формат обучения ДО:\n${SELF_STUDY_TEXT}. Возможно взаимодействие обучающихся.`,
        { codes: ['course_do_self'], note: true },
    ],
    [
        `${SELF_STUDY_TEXT}. Возможно взаимодействие обучающихся.`,
        { codes: ['course_do_self'], note: true },
    ],
    [SELF_STUDY_TEXT, { codes: ['course_do_self'], note: true }],
    ['ДО', { codes: ['course_do'] }],
    ['онлайн', { codes: ['course_online'] }],
    ['Онлайн', { codes: ['course_online'] }],
    ['Онлайн-обучение', { codes: ['course_online'] }],
    ['Онлайн-обучение в записи', { codes: ['course_online_recorded'] }],
    [
        'Live-формат\nПрямые трансляции\nс сохранением на 30 дней после публикации урока',
        { codes: ['course_online_live'], note: true },
    ],
    ['Онлайн + 3 очных модуля', { codes: ['course_online_3_modules'] }],
    ['очно', { codes: ['course_offline'] }],
    ['Очно', { codes: ['course_offline'] }],
    ['Заочная', { codes: ['course_correspondence'] }],
    ['Неакадемический товар, онлайн', { codes: ['course_non_academic_online'] }],
    ['Семейная с прикреплением', { codes: ['course_family_attached'] }],
    ['Семейная без прикрепления', { codes: ['course_family_unattached'] }],
    [
        'Семейная с прикреплением/ Семейная без прикрепления/ Самообразование',
        { codes: ['course_family_attached', 'course_family_unattached', 'course_self_education'] },
    ],
];

const COURSE_FORMATS: ReadonlyMap<string, FormatRule> = new Map(
    COURSE_FORMAT_ROWS.map(([key, rule]) => [formatKey(key), rule] as const),
);

/** N8: форма обучения курса -> коды study_formats (тройная форма -> 3 кода). Пусто -> null. */
export function mapCourseFormat(raw: string, codes: readonly string[]): CourseFormatMatch | null {
    const value = normalizeEmpty(raw);
    if (value === null) return null;
    const rule = COURSE_FORMATS.get(formatKey(value));
    if (rule === undefined) return { unknown: value };
    // код правила удалён из справочника: форма не распознана
    if (!rule.codes.every((code) => codes.includes(code))) return { unknown: value };
    return rule.note ? { codes: rule.codes, note: value } : { codes: rule.codes };
}

/** N5: флаг варианта — любое непустое значение (`Да`, `11 кл`). */
export function isOfferFlagSet(raw: string): boolean {
    return normalizeEmpty(raw) !== null;
}

/** N6: господдержка `+` -> true, остальное -> false. */
export function parseStateSupport(raw: string): boolean {
    return normalizeEmpty(raw) === '+';
}
