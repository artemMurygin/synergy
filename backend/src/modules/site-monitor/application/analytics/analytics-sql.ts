import { ArgumentInvalidError } from '../../../../shared/errors';

export const ANALYTICS_SQL_MIN_CHARS = 10;
export const ANALYTICS_SQL_MAX_CHARS = 8000;

/** Текст аналитического запроса: обрезанные пробелы, длина 10..8000. */
export class AnalyticsSql {
    private constructor(readonly text: string) {}

    static of(raw: string): AnalyticsSql {
        const text = raw.trim();
        if (text.length < ANALYTICS_SQL_MIN_CHARS || text.length > ANALYTICS_SQL_MAX_CHARS) {
            throw new ArgumentInvalidError(
                `SQL length must be ${String(ANALYTICS_SQL_MIN_CHARS)}..${String(ANALYTICS_SQL_MAX_CHARS)} characters`,
            );
        }
        return new AnalyticsSql(text);
    }
}
