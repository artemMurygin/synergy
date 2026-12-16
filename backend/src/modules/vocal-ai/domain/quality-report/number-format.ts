const MINUS = '−';

const MONTHS = [
    'январь',
    'февраль',
    'март',
    'апрель',
    'май',
    'июнь',
    'июль',
    'август',
    'сентябрь',
    'октябрь',
    'ноябрь',
    'декабрь',
];

const MONTHS_GENITIVE = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
];

const MONTHS_SHORT = [
    'янв.',
    'февр.',
    'мар.',
    'апр.',
    'мая',
    'июн.',
    'июл.',
    'авг.',
    'сент.',
    'окт.',
    'нояб.',
    'дек.',
];

/** Europe/Moscow — UTC+3 без перехода на летнее время, как в `ReportPeriod`. */
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

const numberFormat = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
});

export const escapeHtml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const percent = (tenths: number): string => `${numberFormat.format(Math.abs(tenths) / 10)}%`;

/** Изменение со знаком: «+» / «−» (U+2212), ноль без знака. */
export const signed = (deltaTenths: number): string => {
    if (deltaTenths > 0) return `+${percent(deltaTenths)}`;
    if (deltaTenths < 0) return `${MINUS}${percent(deltaTenths)}`;
    return percent(0);
};

export const monthTitle = (reportMonth: string): string => {
    const [year, month] = reportMonth.split('-');
    return `${MONTHS[Number(month) - 1]} ${year}`;
};

const toMsk = (moment: Date): Date => new Date(moment.getTime() + MSK_OFFSET_MS);

/** «Период: 1–8 декабря 2026»: границы данных по МСК, `to` не включается. Период всегда в пределах одного месяца. */
export const periodLine = (from: Date, to: Date): string => {
    const first = toMsk(from);
    const last = toMsk(new Date(to.getTime() - 1));
    const month = MONTHS_GENITIVE[first.getUTCMonth()];
    return `Период: ${String(first.getUTCDate())}–${String(last.getUTCDate())} ${month} ${String(first.getUTCFullYear())}`;
};

/** «15 декабря» из даты YYYY-MM-DD. */
export const dayTitle = (date: string): string => {
    const [, month, day] = date.split('-');
    return `${String(Number(day))} ${MONTHS_GENITIVE[Number(month) - 1]}`;
};

/** Дата базы сравнения коротко: «12 дек.» из YYYY-MM-DD. */
export const shortDate = (date: string): string => {
    const [, month, day] = date.split('-');
    return `${String(Number(day))} ${MONTHS_SHORT[Number(month) - 1]}`;
};
