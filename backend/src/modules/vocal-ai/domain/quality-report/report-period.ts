const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

const pad = (n: number): string => String(n).padStart(2, '0');

/** Полночь 1-го числа (год, месяц 0-11) по МСК в виде момента времени (UTC). */
const mskMonthStart = (year: number, month: number): Date =>
    new Date(Date.UTC(year, month, 1) - MSK_OFFSET_MS);

const monthKey = (year: number, month: number): string => `${String(year)}-${pad(month + 1)}-01`;

/**
 * Период отчёта (Europe/Moscow, UTC+3 без перехода на летнее время).
 * Со 2-го числа: [1-е текущего месяца 00:00, formedAt); 1-го числа: весь прошлый месяц.
 */
export class ReportPeriod {
    private constructor(
        readonly reportDate: string,
        readonly reportMonth: string,
        readonly from: Date,
        readonly to: Date,
    ) {
        Object.freeze(this);
    }

    static forFormation(formedAt: Date): ReportPeriod {
        const msk = new Date(formedAt.getTime() + MSK_OFFSET_MS);
        const year = msk.getUTCFullYear();
        const month = msk.getUTCMonth();
        const day = msk.getUTCDate();
        const reportDate = `${String(year)}-${pad(month + 1)}-${pad(day)}`;

        if (day === 1) {
            const prevYear = month === 0 ? year - 1 : year;
            const prevMonth = month === 0 ? 11 : month - 1;
            return new ReportPeriod(
                reportDate,
                monthKey(prevYear, prevMonth),
                mskMonthStart(prevYear, prevMonth),
                mskMonthStart(year, month),
            );
        }
        return new ReportPeriod(
            reportDate,
            monthKey(year, month),
            mskMonthStart(year, month),
            new Date(formedAt.getTime()),
        );
    }
}
