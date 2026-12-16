import { AnalyticsQueryError } from '../../domain/errors';
import type { AnalyticsCell } from '../../application/analytics/analytics-query-result';

const OID_DATE = 1082;
const OID_TIMESTAMP = 1114;
const OID_TIMESTAMPTZ = 1184;
const DATE_LENGTH = 'YYYY-MM-DD'.length;
const ELLIPSIS = '…';
const QUERY_CANCELED = '57014';
const TIMEOUT_MESSAGE = 'превышено время запроса';

function truncate(text: string, maxChars: number): string {
    const chars = Array.from(text);
    return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}${ELLIPSIS}` : text;
}

function toDate(value: string | number | Date): Date {
    return value instanceof Date ? value : new Date(value);
}

function formatDate(value: unknown): string | undefined {
    if (typeof value === 'string') return value.slice(0, DATE_LENGTH);
    if (typeof value === 'number' || value instanceof Date) {
        return toDate(value).toISOString().slice(0, DATE_LENGTH);
    }
    return undefined;
}

function formatTimestamp(value: unknown): string | undefined {
    if (typeof value === 'number' || value instanceof Date) return toDate(value).toISOString();
    return undefined;
}

/**
 * Приводит значение результата к `AnalyticsCell`. `dataTypeId` - OID типа столбца:
 * по нему отличаются date/timestamp/timestamptz, которые парсер Slonik отдаёт числом или строкой.
 */
export function toAnalyticsCell(
    value: unknown,
    cellMaxChars: number,
    dataTypeId?: number,
): AnalyticsCell {
    if (value === null || value === undefined) return null;
    if (dataTypeId === OID_DATE) {
        const date = formatDate(value);
        if (date !== undefined) return date;
    }
    if (dataTypeId === OID_TIMESTAMP || dataTypeId === OID_TIMESTAMPTZ) {
        const iso = formatTimestamp(value);
        if (iso !== undefined) return iso;
    }
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'string') {
        if (dataTypeId === 1700 && value.trim() !== '' && Number.isFinite(Number(value))) {
            return Number(value);
        }
        return truncate(value, cellMaxChars);
    }
    if (value instanceof Date) return value.toISOString();
    return truncate(
        JSON.stringify(value, (_key, item: unknown) =>
            typeof item === 'bigint' ? Number(item) : item,
        ),
        cellMaxChars,
    );
}

interface ErrorLike {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
}

function findPostgresError(error: unknown): { code: string; message: string } | undefined {
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (typeof current === 'object' && current !== null && !seen.has(current)) {
        seen.add(current);
        const { code, message, cause } = current as ErrorLike;
        if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
            return { code, message: typeof message === 'string' ? message : '' };
        }
        current = cause;
    }
    return undefined;
}

const TIMEOUT_ERROR_NAMES: ReadonlySet<string> = new Set([
    'StatementTimeoutError',
    'IdleTransactionTimeoutError',
]);

function hasTimeoutName(error: unknown): boolean {
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (typeof current === 'object' && current !== null && !seen.has(current)) {
        seen.add(current);
        if (TIMEOUT_ERROR_NAMES.has(current.constructor.name)) return true;
        current = (current as ErrorLike).cause;
    }
    return false;
}

/**
 * Переводит ошибку PostgreSQL в `AnalyticsQueryError`; прочие ошибки возвращает как есть
 * (вызывающий пробрасывает их). Текст сервера берётся без деталей соединения.
 */
export function toAnalyticsQueryError(error: unknown): unknown {
    if (error instanceof AnalyticsQueryError) return error;
    if (hasTimeoutName(error)) return new AnalyticsQueryError('timeout', TIMEOUT_MESSAGE);
    const pg = findPostgresError(error);
    if (pg === undefined) return error;
    if (pg.code === QUERY_CANCELED) return new AnalyticsQueryError('timeout', TIMEOUT_MESSAGE);
    // Сбои соединения и остановка сервера (08xxx, 57Pxx) - не ошибка запроса.
    if (pg.code.startsWith('08') || pg.code.startsWith('57P')) return error;
    return new AnalyticsQueryError('invalid', pg.message);
}
