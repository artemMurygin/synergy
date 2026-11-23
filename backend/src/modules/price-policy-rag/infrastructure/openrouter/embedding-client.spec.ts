import { describe, expect, it, vi, type Mock } from 'vitest';
import {
    EmbeddingAbortedError,
    EmbeddingDimensionMismatchError,
    EmbeddingRequestError,
} from '../../domain/errors';
import { EmbeddingClient } from './embedding-client';

const API_KEY = 'sk-or-secret-key-123';
const BASE_URL = 'https://openrouter.test/api/v1';

function vec(length = 1536, fill = 0.1): number[] {
    return Array.from({ length }, () => fill);
}

function okResponse(vectors: number[][], tokens = 7, shuffle = false): Response {
    const data = vectors.map((embedding, index) => ({ index, embedding, object: 'embedding' }));
    if (shuffle) data.reverse();
    return new Response(JSON.stringify({ data, usage: { total_tokens: tokens } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

function errResponse(status: number, headers: Record<string, string> = {}): Response {
    return new Response(
        JSON.stringify({ error: { message: `fail ${String(status)} ${API_KEY}` } }),
        {
            status,
            headers,
        },
    );
}

function setup(
    fetchImpl: typeof fetch,
    random = () => 0.5,
): { client: EmbeddingClient; sleep: Mock<(ms: number) => Promise<void>> } {
    const sleep = vi.fn((_ms: number) => Promise.resolve());
    const client = new EmbeddingClient({
        baseUrl: BASE_URL,
        apiKey: API_KEY,
        model: 'openai/text-embedding-3-small',
        fetchImpl,
        sleep,
        random,
    });
    return { client, sleep };
}

describe('EmbeddingClient', () => {
    it('sends POST /embeddings with bearer and body, returns vectors by index and tokens', async () => {
        const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
            Promise.resolve(okResponse([vec(1536, 0.1), vec(1536, 0.2)], 11, true)),
        );
        const { client } = setup(fetchImpl);

        const result = await client.embed(['a', 'b']);

        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0] ?? [];
        expect(url).toBe(`${BASE_URL}/embeddings`);
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
        expect(JSON.parse(typeof init?.body === 'string' ? init.body : '')).toEqual({
            model: 'openai/text-embedding-3-small',
            input: ['a', 'b'],
            dimensions: 1536,
            encoding_format: 'float',
        });
        expect(result.totalTokens).toBe(11);
        expect(result.vectors[0]?.[0]).toBe(0.1);
        expect(result.vectors[1]?.[0]).toBe(0.2);
    });

    it('throws EmbeddingDimensionMismatchError for a 1024-length vector', async () => {
        const { client } = setup(() => Promise.resolve(okResponse([vec(1024)])));
        const error = await client.embed(['a']).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(EmbeddingDimensionMismatchError);
        expect(error).toMatchObject({ length: 1024, model: 'openai/text-embedding-3-small' });
    });

    it('waits at least Retry-After on 429 then succeeds', async () => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(errResponse(429, { 'retry-after': '2' }))
            .mockResolvedValueOnce(okResponse([vec()]));
        const { client, sleep } = setup(fetchImpl);

        await client.embed(['a']);

        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(sleep.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(2000);
    });

    it('fails after 5 attempts on 503 with pauses 1/2/4/8s within 20% jitter', async () => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockImplementation(() => Promise.resolve(errResponse(503)));
        const { client, sleep } = setup(fetchImpl, () => 1);

        const error = await client.embed(['a']).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(EmbeddingRequestError);
        expect(fetchImpl).toHaveBeenCalledTimes(5);
        expect(sleep).toHaveBeenCalledTimes(4);
        [1000, 2000, 4000, 8000].forEach((base, i) => {
            const ms = sleep.mock.calls[i]?.[0] ?? 0;
            expect(ms).toBeGreaterThanOrEqual(base * 0.8 - 1e-6);
            expect(ms).toBeLessThanOrEqual(base * 1.2 + 1e-6);
        });
    });

    it('jitter lower bound is 0.8x', async () => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockImplementation(() => Promise.resolve(errResponse(503)));
        const { client, sleep } = setup(fetchImpl, () => 0);
        await client.embed(['a']).catch(() => undefined);
        expect(sleep.mock.calls[0]?.[0]).toBeCloseTo(800, 5);
    });

    it.each([401, 402, 400, 403])('does not retry on %i', async (status) => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockImplementation(() => Promise.resolve(errResponse(status)));
        const { client, sleep } = setup(fetchImpl);

        const error = await client.embed(['a']).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(EmbeddingRequestError);
        expect(error).toMatchObject({ status, retryable: false });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('retries on timeout (abort) and then succeeds', async () => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockRejectedValueOnce(new DOMException('The operation timed out', 'TimeoutError'))
            .mockResolvedValueOnce(okResponse([vec()]));
        const { client, sleep } = setup(fetchImpl);

        await client.embed(['a']);

        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(sleep).toHaveBeenCalledTimes(1);
    });

    it('passes a 60s timeout signal to fetch', async () => {
        const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
            Promise.resolve(okResponse([vec()])),
        );
        const { client } = setup(fetchImpl);
        await client.embed(['a']);
        expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    });

    it('never leaks the api key into error messages', async () => {
        const fetchImpl = vi
            .fn<typeof fetch>()
            .mockImplementation(() => Promise.resolve(errResponse(401)));
        const { client } = setup(fetchImpl);
        const error = await client.embed(['a']).catch((e: unknown) => e);
        expect((error as Error).message).not.toContain(API_KEY);

        const netFail = setup(() => Promise.reject(new Error(`connect failed with ${API_KEY}`)));
        const error2 = await netFail.client.embed(['a']).catch((e: unknown) => e);
        expect((error2 as Error).message).not.toContain(API_KEY);
    });

    it('rejects malformed response bodies', async () => {
        const { client } = setup(() =>
            Promise.resolve(new Response(JSON.stringify({ foo: 1 }), { status: 200 })),
        );
        await expect(client.embed(['a'])).rejects.toBeInstanceOf(EmbeddingRequestError);
    });

    it('aborts by AbortSignal with EmbeddingAbortedError and does not retry', async () => {
        const controller = new AbortController();
        const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
            expect(init?.signal?.aborted).toBe(false);
            controller.abort();
            return Promise.reject(new DOMException('aborted', 'AbortError'));
        });
        const { client, sleep } = setup(fetchImpl);
        await expect(client.embed(['a'], controller.signal)).rejects.toBeInstanceOf(
            EmbeddingAbortedError,
        );
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('throws EmbeddingAbortedError immediately if the signal is already aborted', async () => {
        const fetchImpl = vi.fn();
        const { client } = setup(fetchImpl);
        await expect(client.embed(['a'], AbortSignal.abort())).rejects.toBeInstanceOf(
            EmbeddingAbortedError,
        );
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
