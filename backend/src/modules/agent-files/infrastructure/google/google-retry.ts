import {
    RemoteAccessDeniedError,
    RemoteQuotaExceededError,
    RemoteServiceUnavailableError,
} from '../../domain/errors';

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const DENIED = new Set([403, 404]);
/** Причины 403, означающие превышение частоты запросов: повторяются как 429. */
const RATE_LIMIT_REASONS = new Set([
    'rateLimitExceeded',
    'userRateLimitExceeded',
    'sharingRateLimitExceeded',
]);
const EXPORT_SIZE_REASON = 'exportSizeLimitExceeded';
const DEFAULT_BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 30_000;

export interface GoogleRetryOptions {
    /** Число повторов после первой попытки. */
    maxRetries: number;
    baseDelayMs?: number;
    /** Сон внедряется для тестов. */
    sleep?: (ms: number) => Promise<void>;
    /** Источник джиттера в [0, 1). */
    random?: () => number;
}

/** Ограничитель одновременных тяжёлых операций (миниатюры, экспорты). */
export class Semaphore {
    private active = 0;
    private readonly waiters: (() => void)[] = [];

    constructor(private readonly limit: number) {}

    async run<T>(action: () => Promise<T>): Promise<T> {
        if (this.active >= this.limit)
            await new Promise<void>((resolve) => this.waiters.push(resolve));
        else this.active += 1;
        try {
            return await action();
        } finally {
            const next = this.waiters.shift();
            if (next) next();
            else this.active -= 1;
        }
    }
}

/** Семафор процесса для дорогих чтений Google: не более 4 одновременно. */
export const GOOGLE_EXPENSIVE_READS = new Semaphore(4);

export function httpStatusOf(error: unknown): number | null {
    if (typeof error !== 'object' || error === null) return null;
    const candidate = error as {
        code?: unknown;
        status?: unknown;
        response?: { status?: unknown };
    };
    for (const value of [candidate.response?.status, candidate.status, candidate.code]) {
        const numeric = typeof value === 'string' ? Number(value) : value;
        if (typeof numeric === 'number' && Number.isInteger(numeric)) return numeric;
    }
    return null;
}

/** Причины ошибки Google (`errors[].reason`) из GaxiosError или обычного объекта. */
export function googleReasonsOf(error: unknown): string[] {
    if (typeof error !== 'object' || error === null) return [];
    const candidate = error as {
        errors?: unknown;
        response?: { data?: { error?: { errors?: unknown } } };
    };
    const lists = [candidate.errors, candidate.response?.data?.error?.errors];
    const reasons: string[] = [];
    for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const item of list as unknown[]) {
            const reason = (item as { reason?: unknown } | null)?.reason;
            if (typeof reason === 'string') reasons.push(reason);
        }
    }
    return reasons;
}

const defaultSleep = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Повторяет 429/5xx с экспоненциальной задержкой и джиттером; 403/404 (кроме 403 с причиной превышения частоты) сразу превращает
 * в `RemoteAccessDeniedError`, остальные ошибки пробрасывает как есть.
 */
export async function withGoogleRetry<T>(
    action: () => Promise<T>,
    options: GoogleRetryOptions,
): Promise<T> {
    const sleep = options.sleep ?? defaultSleep;
    const random = options.random ?? Math.random;
    const base = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await action();
        } catch (error) {
            const rawStatus = httpStatusOf(error);
            if (rawStatus === null) throw error;
            const reasons = rawStatus === 403 ? googleReasonsOf(error) : [];
            if (reasons.includes(EXPORT_SIZE_REASON))
                throw new RemoteServiceUnavailableError(
                    'Файл слишком велик для экспорта из Google (лимит 10 МБ)',
                );
            // Квота приходит как 403 с причиной rateLimit: ведём себя как при 429.
            const status = reasons.some((r) => RATE_LIMIT_REASONS.has(r)) ? 429 : rawStatus;
            if (DENIED.has(status))
                throw new RemoteAccessDeniedError(
                    status === 404
                        ? 'Файл Google не найден или недоступен сервисному аккаунту'
                        : 'У сервисного аккаунта нет доступа к файлу Google',
                );
            if (!RETRYABLE.has(status)) throw error;
            if (attempt >= options.maxRetries) {
                if (status === 429)
                    throw new RemoteQuotaExceededError(
                        'Превышена квота запросов Google, повторите позже',
                    );
                throw new RemoteServiceUnavailableError('Сервис Google временно недоступен');
            }
            const delay = Math.min(MAX_DELAY_MS, base * 2 ** attempt) * (0.5 + random() / 2);
            await sleep(delay);
        }
    }
}
