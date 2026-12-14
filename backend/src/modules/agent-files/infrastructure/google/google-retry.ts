import {
    RemoteAccessDeniedError,
    RemoteQuotaExceededError,
    RemoteServiceUnavailableError,
} from '../../domain/errors';

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const DENIED = new Set([403, 404]);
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

const defaultSleep = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Повторяет 429/5xx с экспоненциальной задержкой и джиттером; 403/404 сразу превращает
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
            const status = httpStatusOf(error);
            if (status === null) throw error;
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
