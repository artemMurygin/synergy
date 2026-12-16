const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * Вчерашние сутки по Europe/Moscow (UTC+3 без перехода на летнее время):
 * [вчера 00:00 МСК, сегодня 00:00 МСК) и дата вчера в виде YYYY-MM-DD.
 */
export class ReportDay {
    private constructor(
        readonly date: string,
        readonly from: Date,
        readonly to: Date,
    ) {
        Object.freeze(this);
    }

    static forFormation(formedAt: Date): ReportDay {
        const msk = new Date(formedAt.getTime() + MSK_OFFSET_MS);
        const todayStartUtc = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate());
        const yesterday = new Date(todayStartUtc - DAY_MS);
        const date = `${String(yesterday.getUTCFullYear())}-${pad(yesterday.getUTCMonth() + 1)}-${pad(yesterday.getUTCDate())}`;
        return new ReportDay(
            date,
            new Date(todayStartUtc - DAY_MS - MSK_OFFSET_MS),
            new Date(todayStartUtc - MSK_OFFSET_MS),
        );
    }
}
