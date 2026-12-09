import { describe, expect, it, vi, type Mock } from 'vitest';
import {
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    HhTemporaryError,
    RecruitingNotConfiguredError,
} from '../../../domain/errors';
import { HttpHhClient } from '../../../infrastructure/hh/http-hh-client';

const TOKEN = 'secret-token-123';

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

function createClient(
    fetchImpl: typeof fetch,
    token: string | null = TOKEN,
): { client: HttpHhClient; logger: Record<'warn' | 'error' | 'log' | 'debug', Mock> } {
    const logger = { warn: vi.fn(), error: vi.fn(), log: vi.fn(), debug: vi.fn() };
    const client = new HttpHhClient({
        baseUrl: 'https://api.hh.ru',
        userAgent: 'SynergyApp/1.0 (hr@example.com)',
        getAccessToken: () => token,
        fetch: fetchImpl,
        retryDelayMs: 0,
        maxRetries: 3,
        logger,
    });
    return { client, logger };
}

describe('HttpHhClient', () => {
    it('ставит Authorization и HH-User-Agent и возвращает JSON', async () => {
        const fetchMock = vi.fn().mockResolvedValue(json(200, { found: 1 }));
        const { client } = createClient(fetchMock);

        const result = await client.get('/resumes', new URLSearchParams({ text: 'a' }));

        expect(result).toEqual({ found: 1 });
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://api.hh.ru/resumes?text=a');
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
        expect(headers['HH-User-Agent']).toBe('SynergyApp/1.0 (hr@example.com)');
    });

    it('без токена бросает RecruitingNotConfiguredError без запроса', async () => {
        const fetchMock = vi.fn();
        const { client } = createClient(fetchMock, null);
        await expect(client.get('/resumes', new URLSearchParams())).rejects.toBeInstanceOf(
            RecruitingNotConfiguredError,
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        [403, 'token_expired'],
        [403, 'token_revoked'],
        [403, 'bad_authorization'],
        [401, 'something_else'],
        [403, 'forbidden'],
    ])('%i %s -> HhAuthorizationLostError без повтора', async (status, value) => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(json(status, { errors: [{ type: 'oauth', value }] }));
        const { client } = createClient(fetchMock);
        await expect(client.get('/resumes', new URLSearchParams())).rejects.toBeInstanceOf(
            HhAuthorizationLostError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        'daily_resume_search_limit_exceeded',
        'daily_resume_search_limit_without_services_exceeded',
    ])('429 %s -> HhDailyLimitError без повтора', async (value) => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(json(429, { errors: [{ type: 'forbidden', value }] }));
        const { client } = createClient(fetchMock);
        await expect(client.get('/resumes', new URLSearchParams())).rejects.toBeInstanceOf(
            HhDailyLimitError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('400 -> HhInvalidParamsError с текстом hh', async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            json(400, {
                description: 'Bad argument',
                errors: [{ type: 'bad_argument', value: 'area' }],
            }),
        );
        const { client } = createClient(fetchMock);
        const error = await client.get('/resumes', new URLSearchParams()).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(HhInvalidParamsError);
        expect((error as Error).message).toContain('Bad argument');
        expect((error as Error).message).toContain('area');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('5xx повторяется и затем успех', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(json(502, {}))
            .mockResolvedValueOnce(json(503, {}))
            .mockResolvedValueOnce(json(200, { ok: true }));
        const { client } = createClient(fetchMock);
        await expect(client.get('/resumes', new URLSearchParams())).resolves.toEqual({ ok: true });
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('5xx: 1 запрос + 3 повтора, затем HhTemporaryError', async () => {
        const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(json(500, {})));
        const { client } = createClient(fetchMock);
        await expect(client.get('/resumes', new URLSearchParams())).rejects.toBeInstanceOf(
            HhTemporaryError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('сетевая ошибка повторяется, затем HhTemporaryError', async () => {
        const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
        const { client } = createClient(fetchMock);
        await expect(client.get('/resumes', new URLSearchParams())).rejects.toBeInstanceOf(
            HhTemporaryError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('не пишет токен в логи и сообщения ошибок', async () => {
        const fetchMock = vi.fn().mockRejectedValue(new Error(`boom ${TOKEN}`));
        const { client, logger } = createClient(fetchMock);
        const error = await client.get('/resumes', new URLSearchParams()).catch((e: unknown) => e);
        const logged = JSON.stringify([
            logger.warn.mock.calls,
            logger.error.mock.calls,
            logger.log.mock.calls,
            logger.debug.mock.calls,
        ]);
        expect(logged).not.toContain(TOKEN);
        expect((error as Error).message).not.toContain(TOKEN);
    });
});
