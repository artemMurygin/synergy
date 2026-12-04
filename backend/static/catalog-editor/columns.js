/** Колонки таблицы записей и форматтеры ячеек. Ширины - базовые: название и организация тянутся, уровень подстраивается под справочник (records-grid.js). */

const COMMON = [
    { id: 'expand', width: 48, align: 'left', title: '' },
    { id: 'id', width: 84, align: 'left', title: 'ID', sort: 'source_id' },
    { id: 'title', width: 352, align: 'left', sort: 'title' },
    { id: 'level', width: 140, align: 'left' },
    { id: 'organisation', width: 140, align: 'left', title: 'Организация' },
    { id: 'offers', width: 80, align: 'right', title: 'Вариантов' },
    { id: 'price', width: 184, align: 'right' },
    { id: 'edited', width: 124, align: 'left', title: 'Изменено', sort: 'updated_at' },
];

const TITLE_MIN_WIDTH = 240;
const TITLE_PREFERRED_WIDTH = 320;
const TITLE_COMFORT_WIDTH = 520;

/**
 * Ширины гибких колонок под доступное место: сначала минимумы, затем название до 320 px,
 * уровень до самой длинной подписи, название до 520 px, организация до самой длинной подписи, остаток - названию. Места мало - минимумы и прокрутка.
 */
export function flexWidths(available, { level: [levelMin, levelMax], organisation: [organisationMin, organisationMax] }) {
    let extra = Math.max(0, Math.floor(available) - TITLE_MIN_WIDTH - levelMin - organisationMin);
    const take = (limit) => {
        const amount = Math.max(0, Math.min(extra, limit));
        extra -= amount;
        return amount;
    };
    let title = TITLE_MIN_WIDTH + take(TITLE_PREFERRED_WIDTH - TITLE_MIN_WIDTH);
    const level = levelMin + take(levelMax - levelMin);
    title += take(TITLE_COMFORT_WIDTH - title);
    const organisation = organisationMin + take(organisationMax - organisationMin);
    title += extra;
    return { title, level, organisation };
}

function build(titles) {
    return COMMON.map((column) => ({ ...column, title: titles[column.id] ?? column.title ?? '' }));
}

export const PROGRAM_COLUMNS = build({ title: 'Программа', level: 'Уровень', price: 'Цена в год' });
export const COURSE_COLUMNS = build({ title: 'Курс', level: 'Вид курса', price: 'Цена за курс' });

export function recordColumns(kind) {
    if (kind === 'program') return PROGRAM_COLUMNS;
    if (kind === 'course') return COURSE_COLUMNS;
    throw new Error(`Неизвестный вид записи: ${String(kind)}`);
}

const NBSP = ' ';
const DASH = '—';

/** Сумма в рублях: разряды неразрывным пробелом, копейки только когда они есть. */
export function formatAmount(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
    const cents = Math.round(value * 100);
    const rubles = Math.trunc(cents / 100);
    const rest = Math.abs(cents % 100);
    const grouped = String(rubles).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
    return rest === 0 ? grouped : `${grouped},${String(rest).padStart(2, '0')}`;
}

/** «119 000 – 245 000 ₽»; одна цена - без диапазона; нет цен - «—». */
export function formatPriceRange(min, max) {
    const hasMin = typeof min === 'number' && Number.isFinite(min);
    const hasMax = typeof max === 'number' && Number.isFinite(max);
    if (!hasMin && !hasMax) return DASH;
    if (!hasMin || !hasMax || min === max) return `${formatAmount(hasMin ? min : max)} ₽`;
    return `${formatAmount(min)} – ${formatAmount(max)} ₽`;
}

const MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const two = (n) => String(n).padStart(2, '0');
const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Отметка правки: кто и когда; запись не правили - `edited: false`, «—». */
export function formatEdited({ updatedBy, updatedAt }, now = new Date()) {
    if (updatedAt === null || updatedAt === undefined) {
        return updatedBy ? { edited: true, by: updatedBy, at: DASH } : { edited: false, by: '', at: DASH };
    }
    const by = updatedBy || DASH;
    const date = new Date(updatedAt);
    if (Number.isNaN(date.getTime())) return { edited: true, by, at: DASH };
    const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    let at;
    if (sameDay(date, now)) at = `сегодня, ${time}`;
    else if (sameDay(date, yesterday)) at = `вчера, ${time}`;
    else if (date.getFullYear() === now.getFullYear()) at = `${date.getDate()} ${MONTHS[date.getMonth()]}, ${time}`;
    else at = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    return { edited: true, by, at };
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Для мест, где текст всё же попадает в разметку (атрибуты, подсказки). Ячейки пишутся через `textContent`. */
export function escapeText(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/** Текст ячейки как есть, пустое - «—». */
export function textOrDash(value) {
    if (value === null || value === undefined) return DASH;
    const text = String(value);
    return text.trim() === '' ? DASH : text;
}
