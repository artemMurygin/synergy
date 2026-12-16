import { IdleTransactionTimeoutError, InvalidInputError, StatementTimeoutError } from 'slonik';
import { AnalyticsQueryError } from '../../domain/errors';
import type { AnalyticsCell } from '../../application/analytics/analytics-query-result';

const OID_DATE = 1082;
const OID_TIMESTAMP = 1114;
const OID_TIMESTAMPTZ = 1184;
const DATE_LENGTH = 'YYYY-MM-DD'.length;
const ELLIPSIS = '…';
const QUERY_CANCELED = '57014';
const LOCK_NOT_AVAILABLE = '55P03';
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

const QUERY_ERROR_CLASSES: readonly string[] = ['21', '22', '42', '0A'];
const QUERY_ERROR_CODES: ReadonlySet<string> = new Set(['25006', '54001']);
const TIMEOUT_CODES: ReadonlySet<string> = new Set([QUERY_CANCELED, LOCK_NOT_AVAILABLE]);

interface SqlStateError {
    code: string;
    message: string;
}

function isSqlStateError(value: object): value is SqlStateError {
    return (
        'code' in value &&
        typeof value.code === 'string' &&
        'message' in value &&
        typeof value.message === 'string'
    );
}

function causeOf(value: object): unknown {
    return 'cause' in value ? value.cause : undefined;
}

function findSqlStateError(error: unknown): SqlStateError | undefined {
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (typeof current === 'object' && current !== null && !seen.has(current)) {
        seen.add(current);
        if (isSqlStateError(current)) return current;
        current = causeOf(current);
    }
    return undefined;
}

function isQueryErrorCode(code: string): boolean {
    return QUERY_ERROR_CODES.has(code) || QUERY_ERROR_CLASSES.some((cls) => code.startsWith(cls));
}

/**
 * Переводит ошибку запроса в `AnalyticsQueryError`: таймауты — `timeout`, ошибки текста запроса
 * и данных (классы 21, 22, 42, 0A, запись в READ ONLY) — `invalid` с текстом сервера.
 * Сбои соединения, ресурсов и конфигурации возвращаются как есть: вызывающий их пробрасывает.
 */
export function toAnalyticsQueryError(error: unknown): unknown {
    if (error instanceof AnalyticsQueryError) return error;
    if (error instanceof StatementTimeoutError || error instanceof IdleTransactionTimeoutError) {
        return new AnalyticsQueryError('timeout', TIMEOUT_MESSAGE);
    }
    // Slonik заменяет 22P02 на InvalidInputError без кода и причины.
    if (error instanceof InvalidInputError)
        return new AnalyticsQueryError('invalid', error.message);
    const sqlState = findSqlStateError(error);
    if (sqlState === undefined) return error;
    if (TIMEOUT_CODES.has(sqlState.code))
        return new AnalyticsQueryError('timeout', TIMEOUT_MESSAGE);
    if (isQueryErrorCode(sqlState.code))
        return new AnalyticsQueryError('invalid', sqlState.message);
    return error;
}
