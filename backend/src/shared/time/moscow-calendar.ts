const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = [
    'воскресенье',
    'понедельник',
    'вторник',
    'среда',
    'четверг',
    'пятница',
    'суббота',
];

export interface DatePeriod {
    readonly from: string;
    readonly to: string;
}

export interface MoscowCalendarDescription {
    readonly date: string;
    readonly time: string;
    readonly weekday: string;
    readonly timeZone: 'Europe/Moscow';
    readonly periods: {
        readonly today: DatePeriod;
        readonly yesterday: DatePeriod;
        readonly currentWeek: DatePeriod;
        readonly lastWeek: DatePeriod;
        readonly currentMonth: DatePeriod;
        readonly lastMonth: DatePeriod;
    };
}

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

const formatDate = (day: Date): string =>
    `${pad(day.getUTCFullYear(), 4)}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;

const addDays = (day: Date, days: number): Date => new Date(day.getTime() + days * DAY_MS);

const period = (from: Date, to: Date): DatePeriod => ({
    from: formatDate(from),
    to: formatDate(to),
});

export class MoscowCalendar {
    private readonly instant: number;

    constructor(now: Date) {
        this.instant = now.getTime();
    }

    describe(): MoscowCalendarDescription {
        const local = new Date(this.instant + MOSCOW_OFFSET_MS);
        const today = new Date(
            Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
        );
        const daysSinceMonday = (today.getUTCDay() + 6) % 7;
        const weekStart = addDays(today, -daysSinceMonday);
        const year = today.getUTCFullYear();
        const month = today.getUTCMonth();
        const monthStart = new Date(Date.UTC(year, month, 1));
        const nextMonthStart = new Date(Date.UTC(year, month + 1, 1));
        const lastMonthStart = new Date(Date.UTC(year, month - 1, 1));

        return {
            date: formatDate(today),
            time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
            weekday: WEEKDAYS[today.getUTCDay()] ?? '',
            timeZone: 'Europe/Moscow',
            periods: {
                today: period(today, today),
                yesterday: period(addDays(today, -1), addDays(today, -1)),
                currentWeek: period(weekStart, addDays(weekStart, 6)),
                lastWeek: period(addDays(weekStart, -7), addDays(weekStart, -1)),
                currentMonth: period(monthStart, addDays(nextMonthStart, -1)),
                lastMonth: period(lastMonthStart, addDays(monthStart, -1)),
            },
        };
    }
}
