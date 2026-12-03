/** Вход редактора каталога: токен доступа только в памяти страницы (D3). */

let accessToken = null;
let pendingRefresh = null;

export class AuthError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = 'AuthError';
        this.status = status;
        this.code = code;
    }
}

async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

async function authError(response) {
    const body = await readJson(response);
    const code = body && typeof body.code === 'string' ? body.code : null;
    const message = body && typeof body.message === 'string' ? body.message : 'Ошибка входа';
    return new AuthError(response.status, code, message);
}

export function getAccessToken() {
    return accessToken;
}

async function fetchMe() {
    const response = await fetch('/auth/me', {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: 'same-origin',
    });
    if (!response.ok) throw await authError(response);
    return response.json();
}

export async function login(loginName, password) {
    const response = await fetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ login: loginName, password }),
    });
    if (!response.ok) throw await authError(response);
    const body = await response.json();
    accessToken = body.accessToken;
    return fetchMe();
}

/** Новый токен по refresh-cookie; null - сессии нет. Параллельные вызовы делят один запрос. */
export function refreshAccessToken() {
    if (pendingRefresh !== null) return pendingRefresh;
    pendingRefresh = (async () => {
        try {
            const response = await fetch('/auth/refresh', {
                method: 'POST',
                credentials: 'same-origin',
            });
            if (!response.ok) {
                accessToken = null;
                return null;
            }
            const body = await response.json();
            accessToken = body.accessToken;
            return accessToken;
        } finally {
            pendingRefresh = null;
        }
    })();
    return pendingRefresh;
}

export async function restoreSession() {
    const token = await refreshAccessToken();
    if (token === null) return null;
    return fetchMe();
}

export async function logout() {
    try {
        await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
        // Сеть недоступна: токен всё равно сбрасывается локально.
    } finally {
        accessToken = null;
    }
}

export function hasCatalogEdit(me) {
    if (!me || !Array.isArray(me.permissions)) return false;
    return me.permissions.some((entry) => entry && entry.permission === 'catalog.edit');
}
