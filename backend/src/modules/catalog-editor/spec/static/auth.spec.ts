import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    getAccessToken,
    hasCatalogEdit,
    login,
    logout,
    refreshAccessToken,
    restoreSession,
} from '../../../../../static/catalog-editor/auth.js';

const ME = {
    id: 'u1',
    login: 'ivanova',
    fullName: 'Иванова Анна',
    permissions: [{ permission: 'catalog.edit' }],
};

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

describe('auth.js', () => {
    const fetchMock = vi.fn();
    const localSet = vi.fn();
    const sessionSet = vi.fn();
    beforeEach(() => {
        fetchMock.mockReset();
        localSet.mockReset();
        sessionSet.mockReset();
        vi.stubGlobal('fetch', fetchMock);
        vi.stubGlobal('localStorage', { setItem: localSet, getItem: vi.fn() });
        vi.stubGlobal('sessionStorage', { setItem: sessionSet, getItem: vi.fn() });
    });
    afterEach(async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
        await logout();
        vi.unstubAllGlobals();
    });

    it('login: POST /auth/login, токен в памяти, затем GET /auth/me', async () => {
        fetchMock
            .mockResolvedValueOnce(json(200, { accessToken: 'tok-1', expiresIn: 900 }))
            .mockResolvedValueOnce(json(200, ME));

        const me = await login('ivanova', 'secret');

        expect(me).toEqual(ME);
        expect(getAccessToken()).toBe('tok-1');
        const [loginUrl, loginInit] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(loginUrl).toBe('/auth/login');
        expect(loginInit.method).toBe('POST');
        expect(JSON.parse(loginInit.body as string)).toEqual({
            login: 'ivanova',
            password: 'secret',
        });
        const [meUrl, meInit] = fetchMock.mock.calls[1] as [string, RequestInit];
        expect(meUrl).toBe('/auth/me');
        expect((meInit.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    });

    it('login: неверные данные - ошибка с status и code, токена нет', async () => {
        fetchMock.mockResolvedValueOnce(
            json(401, { statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'x' }),
        );

        await expect(login('a', 'b')).rejects.toMatchObject({
            status: 401,
            code: 'INVALID_CREDENTIALS',
        });
        expect(getAccessToken()).toBeNull();
    });

    it('токен не попадает в localStorage и sessionStorage', async () => {
        fetchMock
            .mockResolvedValueOnce(json(200, { accessToken: 'tok-1' }))
            .mockResolvedValueOnce(json(200, ME));
        await login('a', 'b');

        expect(localSet).not.toHaveBeenCalled();
        expect(sessionSet).not.toHaveBeenCalled();
    });

    it('restoreSession: POST /auth/refresh без тела, затем /auth/me', async () => {
        fetchMock
            .mockResolvedValueOnce(json(200, { accessToken: 'tok-2' }))
            .mockResolvedValueOnce(json(200, ME));

        const me = await restoreSession();

        expect(me).toEqual(ME);
        expect(getAccessToken()).toBe('tok-2');
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/auth/refresh');
        expect(init.method).toBe('POST');
        expect(init.credentials).toBe('same-origin');
    });

    it('restoreSession: нет сессии (401) - null, без ошибки', async () => {
        fetchMock.mockResolvedValueOnce(json(401, { code: 'TOKEN_INVALID' }));

        expect(await restoreSession()).toBeNull();
        expect(getAccessToken()).toBeNull();
    });

    it('restoreSession: сбой сети пробрасывается', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('network'));

        await expect(restoreSession()).rejects.toThrow('network');
    });

    it('refreshAccessToken: обновляет токен, при отказе очищает и возвращает null', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { accessToken: 'tok-3' }));
        expect(await refreshAccessToken()).toBe('tok-3');
        expect(getAccessToken()).toBe('tok-3');

        fetchMock.mockResolvedValueOnce(json(401, { code: 'TOKEN_INVALID' }));
        expect(await refreshAccessToken()).toBeNull();
        expect(getAccessToken()).toBeNull();
    });

    it('параллельные refreshAccessToken делают один запрос', async () => {
        fetchMock.mockResolvedValue(json(200, { accessToken: 'tok-4' }));

        const [a, b] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);

        expect(a).toBe('tok-4');
        expect(b).toBe('tok-4');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('logout: POST /auth/logout и очистка токена, даже если запрос упал', async () => {
        fetchMock
            .mockResolvedValueOnce(json(200, { accessToken: 'tok-5' }))
            .mockResolvedValueOnce(json(200, ME));
        await login('a', 'b');
        fetchMock.mockRejectedValueOnce(new TypeError('network'));

        await logout();

        expect(getAccessToken()).toBeNull();
        const [url, init] = fetchMock.mock.calls[2] as [string, RequestInit];
        expect(url).toBe('/auth/logout');
        expect(init.method).toBe('POST');
    });

    it('hasCatalogEdit: только право catalog.edit', () => {
        expect(hasCatalogEdit(ME)).toBe(true);
        expect(hasCatalogEdit({ permissions: [{ permission: 'tasks.read' }] })).toBe(false);
        expect(hasCatalogEdit({ permissions: [] })).toBe(false);
        expect(hasCatalogEdit(null)).toBe(false);
        expect(hasCatalogEdit({})).toBe(false);
    });
});
