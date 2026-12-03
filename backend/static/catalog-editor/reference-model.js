/** Чистая логика разделов «Организации», «Квалификация», «Справочники»: без DOM, покрыта тестами. */

export const GROUP_CODES = ['distance', 'offline', 'part_time', 'evening_weekend'];

export const GROUP_LABELS = {
    distance: 'Дистанционно',
    offline: 'Очно',
    part_time: 'Заочно',
    evening_weekend: 'Вечер и выходные',
};

/** Четыре справочника: порядок = порядок в левом списке; `key` - поле ответа `/dictionaries`. */
export const DICTIONARY_META = {
    'study-formats': {
        key: 'studyFormats',
        kind: 'study_format',
        title: 'Формы обучения',
        nominative: 'форму обучения',
        createLabel: 'Добавить форму',
        hint: 'Общие для вариантов программ и курсов. Группы определяют, что агент найдёт по запросам «дистанционно», «очно», «заочно», «вечером и в выходные».',
        usageLabel: 'Вариантов',
        groups: true,
    },
    'program-levels': {
        key: 'programLevels',
        kind: 'program_level',
        title: 'Уровни программ',
        nominative: 'уровень программы',
        createLabel: 'Добавить уровень',
        hint: 'Уровень образования программы: бакалавриат, магистратура и т. д. Агент ищет по ним программы.',
        usageLabel: 'Программ',
        groups: false,
    },
    'admission-bases': {
        key: 'admissionBases',
        kind: 'admission_base',
        title: 'Основы поступления',
        nominative: 'основу поступления',
        createLabel: 'Добавить основу',
        hint: 'На базе какого образования поступает студент. Используется в вариантах и вступительных испытаниях программ.',
        usageLabel: 'Использований',
        groups: false,
    },
    'course-kinds': {
        key: 'courseKinds',
        kind: 'course_kind',
        title: 'Виды курсов',
        nominative: 'вид курса',
        createLabel: 'Добавить вид',
        hint: 'Вид курса: повышение квалификации, переподготовка, ДПО. Агент ищет по ним курсы.',
        usageLabel: 'Курсов',
        groups: false,
    },
};

/**
 * Кнопки «выше/ниже»: пара соседних значений обменивается порядком.
 * Возвращает два PATCH `{ id, sortOrder }` или null у края списка.
 */
export function swapOrder(entries, id, direction) {
    const sorted = [...entries].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const index = sorted.findIndex((entry) => entry.id === id);
    const neighbourIndex = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || neighbourIndex < 0 || neighbourIndex >= sorted.length) return null;
    const moved = sorted[index];
    const neighbour = sorted[neighbourIndex];
    if (moved.sortOrder === neighbour.sortOrder) {
        const shift = direction === 'up' ? -1 : 1;
        return [
            { id: moved.id, sortOrder: neighbour.sortOrder + shift },
            { id: neighbour.id, sortOrder: moved.sortOrder },
        ];
    }
    return [
        { id: moved.id, sortOrder: neighbour.sortOrder },
        { id: neighbour.id, sortOrder: moved.sortOrder },
    ];
}

/** Включает или выключает группу поиска; результат в каноническом порядке. */
export function toggleGroup(groups, code) {
    const current = new Set(groups ?? []);
    if (current.has(code)) current.delete(code);
    else current.add(code);
    return GROUP_CODES.filter((item) => current.has(item));
}

/** Правки, меняющие описания записей в поиске: название и порядок значения, название организации. */
export function needsImpact(edit) {
    if (edit.entity === 'dictionary') return edit.field === 'name' || edit.field === 'sortOrder';
    if (edit.entity === 'organisation') return edit.field === 'name';
    return false;
}

/** Имя сущности для `GET /impact`. */
export function impactEntityOf(edit) {
    if (edit.entity === 'organisation') return 'organisation';
    const meta = DICTIONARY_META[edit.dictionary];
    if (!meta) throw new Error(`Неизвестный справочник: ${String(edit.dictionary)}`);
    return meta.kind;
}

export function impactSummary(impact) {
    const programs = Number(impact.programs) || 0;
    const courses = Number(impact.courses) || 0;
    return { programs, courses, total: programs + courses };
}

export function canDeleteOrganisation(org) {
    return org.programsCount === 0 && org.coursesCount === 0;
}

export function canDeleteProject(project) {
    return project.programsCount === 0;
}

const pad = (value) => String(value).padStart(2, '0');
const clock = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const dayKey = (date) => date.getFullYear() * 10000 + date.getMonth() * 100 + date.getDate();

/** Колонка «Изменено»: автор и «сегодня, 11:20» / «вчера, 18:05» / «20.11.2026, 09:00»; нет отметки - null. */
export function formatEdited(author, updatedAt, now = new Date()) {
    if (!updatedAt) return null;
    const date = new Date(updatedAt);
    if (Number.isNaN(date.getTime())) return null;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    let when;
    if (dayKey(date) === dayKey(now)) when = `сегодня, ${clock(date)}`;
    else if (dayKey(date) === dayKey(yesterday)) when = `вчера, ${clock(date)}`;
    else when = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}, ${clock(date)}`;
    return { author: author || null, when };
}
