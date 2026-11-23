import { describe, expect, it, vi } from 'vitest';
import { RerankError } from '../../domain/errors';
import { Reranker } from './reranker';

const API_KEY = 'sk-or-secret-key-123';
const BASE_URL = 'https://openrouter.test/api/v1';
const MODEL = 'cohere/rerank-v3.5';

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status });
}

function setup(fetchImpl: typeof fetch, documentChars = 2000): Reranker {
    return new Reranker({
        baseUrl: BASE_URL,
        apiKey: API_KEY,
        model: MODEL,
        documentChars,
        fetchImpl,
    });
}

describe('Reranker', () => {
    it('sends POST /rerank with bearer and body, sorts results by score', async () => {
        const fetchImpl = vi.fn((_u: string | URL | Request, _i?: RequestInit) =>
            Promise.resolve(
                json({
                    results: [
                        { index: 0, relevance_score: 0.2 },
                        { index: 2, relevance_score: 0.9 },
                        { index: 1, relevance_score: 0.5 },
                    ],
                }),
            ),
        );
        const scores = await setup(fetchImpl).rerank(
            'q',
            ['a', 'b', 'c'],
            3,
            new AbortController().signal,
        );
        expect(scores).toEqual([
            { index: 2, score: 0.9 },
            { index: 1, score: 0.5 },
            { index: 0, score: 0.2 },
        ]);
        const [url, init] = fetchImpl.mock.calls[0];
        expect(url).toBe(`${BASE_URL}/rerank`);
        expect(init?.method).toBe('POST');
        expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${API_KEY}`);
        expect(JSON.parse(init?.body as string)).toEqual({
            model: MODEL,
            query: 'q',
            documents: ['a', 'b', 'c'],
            top_n: 3,
        });
    });

    it('truncates documents to documentChars', async () => {
        const fetchImpl = vi.fn((_u: string | URL | Request, _i?: RequestInit) =>
            Promise.resolve(json({ results: [] })),
        );
        await setup(fetchImpl, 5).rerank(
            'q',
            ['1234567890', 'ab'],
            2,
            new AbortController().signal,
        );
        const body = JSON.parse(fetchImpl.mock.calls[0][1]?.body as string) as {
            documents: string[];
        };
        expect(body.documents).toEqual(['12345', 'ab']);
    });

    it('throws RerankError on HTTP error without leaking the key', async () => {
        const fetchImpl = vi.fn(() => Promise.resolve(json({ error: API_KEY }, 503)));
        const error = await setup(fetchImpl)
            .rerank('q', ['a'], 1, new AbortController().signal)
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(RerankError);
        expect((error as RerankError).status).toBe(503);
        expect((error as RerankError).message).not.toContain(API_KEY);
    });

    it('throws RerankError on invalid response', async () => {
        const fetchImpl = vi.fn(() => Promise.resolve(json({ results: [{ index: 'x' }] })));
        await expect(
            setup(fetchImpl).rerank('q', ['a'], 1, new AbortController().signal),
        ).rejects.toBeInstanceOf(RerankError);
    });

    it('throws RerankError when body is not JSON', async () => {
        const fetchImpl = vi.fn(() => Promise.resolve(new Response('oops', { status: 200 })));
        await expect(
            setup(fetchImpl).rerank('q', ['a'], 1, new AbortController().signal),
        ).rejects.toBeInstanceOf(RerankError);
    });

    it('throws RerankError on abort and passes the signal to fetch', async () => {
        const controller = new AbortController();
        const fetchImpl = vi.fn((_u: string | URL | Request, init?: RequestInit) => {
            expect(init?.signal).toBe(controller.signal);
            return Promise.reject(new DOMException('aborted', 'AbortError'));
        });
        controller.abort();
        await expect(
            setup(fetchImpl).rerank('q', ['a'], 1, controller.signal),
        ).rejects.toMatchObject({ name: 'RerankError', aborted: true });
    });
});
