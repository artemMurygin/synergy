import { z } from 'zod';
import {
    EmbeddingAbortedError,
    EmbeddingDimensionMismatchError,
    EmbeddingRequestError,
} from '../../domain/errors';
import { EmbeddingClientPort, type EmbedResult } from '../../domain/ports/embedding-client.port';

export interface EmbeddingClientOptions {
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly model: string;
    readonly fetchImpl: typeof fetch;
    readonly sleep: (ms: number) => Promise<void>;
    readonly random: () => number;
}

const DIMENSIONS = 1536;
const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 1000;
const JITTER = 0.2;
const TIMEOUT_MS = 60_000;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504, 524, 529]);

const responseSchema = z.object({
    data: z.array(
        z.object({ index: z.number().int().nonnegative(), embedding: z.array(z.number()) }),
    ),
    usage: z.object({ total_tokens: z.number() }),
});

/** Клиент эмбеддингов OpenRouter: повторы с экспоненциальной паузой, таймаут, проверка размерности. */
export class EmbeddingClient extends EmbeddingClientPort {
    constructor(private readonly options: EmbeddingClientOptions) {
        super();
    }

    async embed(texts: readonly string[], signal?: AbortSignal): Promise<EmbedResult> {
        let lastError: EmbeddingRequestError | null = null;
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
            if (signal?.aborted === true) throw new EmbeddingAbortedError();
            const outcome = await this.attempt(texts, signal);
            if (outcome.kind === 'ok') return outcome.result;
            lastError = outcome.error;
            if (!outcome.error.retryable || attempt === MAX_ATTEMPTS) break;
            await this.options.sleep(this.pause(attempt, outcome.retryAfterMs));
        }
        throw lastError ?? new EmbeddingRequestError('Запрос эмбеддингов не выполнен', null, false);
    }

    private pause(attempt: number, retryAfterMs: number | null): number {
        const base = BASE_DELAY_MS * 2 ** (attempt - 1);
        const jittered = base * (1 - JITTER + 2 * JITTER * this.options.random());
        return retryAfterMs !== null ? Math.max(jittered, retryAfterMs) : jittered;
    }

    private async attempt(
        texts: readonly string[],
        signal: AbortSignal | undefined,
    ): Promise<
        | { kind: 'ok'; result: EmbedResult }
        | { kind: 'error'; error: EmbeddingRequestError; retryAfterMs: number | null }
    > {
        const { baseUrl, apiKey, model, fetchImpl } = this.options;
        let response: Response;
        try {
            response = await fetchImpl(`${baseUrl}/embeddings`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model,
                    input: texts,
                    dimensions: DIMENSIONS,
                    encoding_format: 'float',
                }),
                signal:
                    signal === undefined
                        ? AbortSignal.timeout(TIMEOUT_MS)
                        : AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
            });
        } catch (cause) {
            if (signal?.aborted === true) throw new EmbeddingAbortedError();
            const name = cause instanceof Error ? cause.name : 'Error';
            const timedOut = name === 'TimeoutError' || name === 'AbortError';
            const message = timedOut
                ? `Таймаут запроса эмбеддингов (${String(TIMEOUT_MS / 1000)} с)`
                : `Сетевая ошибка запроса эмбеддингов (${name})`;
            return {
                kind: 'error',
                error: new EmbeddingRequestError(message, null, true),
                retryAfterMs: null,
            };
        }

        if (!response.ok) {
            const retryable = RETRYABLE_STATUSES.has(response.status);
            return {
                kind: 'error',
                error: new EmbeddingRequestError(
                    `OpenRouter эмбеддинги: HTTP ${String(response.status)}`,
                    response.status,
                    retryable,
                ),
                retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
            };
        }

        let body: unknown;
        try {
            body = await response.json();
        } catch {
            return {
                kind: 'error',
                error: new EmbeddingRequestError(
                    'OpenRouter эмбеддинги: ответ не JSON',
                    response.status,
                    false,
                ),
                retryAfterMs: null,
            };
        }
        const parsed = responseSchema.safeParse(body);
        if (!parsed.success || parsed.data.data.length !== texts.length) {
            return {
                kind: 'error',
                error: new EmbeddingRequestError(
                    'OpenRouter эмбеддинги: неожиданный формат ответа',
                    response.status,
                    false,
                ),
                retryAfterMs: null,
            };
        }
        const sorted = [...parsed.data.data].sort((a, b) => a.index - b.index);
        for (const item of sorted) {
            if (item.embedding.length !== DIMENSIONS) {
                throw new EmbeddingDimensionMismatchError(model, item.embedding.length);
            }
        }
        return {
            kind: 'ok',
            result: {
                vectors: sorted.map((item) => item.embedding),
                totalTokens: parsed.data.usage.total_tokens,
            },
        };
    }
}

function parseRetryAfter(value: string | null): number | null {
    if (value === null) return null;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(value);
    return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}
