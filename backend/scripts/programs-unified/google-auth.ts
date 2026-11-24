import { google } from 'googleapis';

/** Права сервисного аккаунта: чтение книг-источников и запись в сводную таблицу. */
export const GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.readonly',
];

/** Источник access-токена Google: ключ сервисного аккаунта или подставной в тестах. */
export type TokenProvider = () => Promise<string>;

export interface ServiceAccountCredentials {
    email: string;
    privateKey: string;
}

type ServiceAccountEnv = Partial<
    Record<'GOOGLE_SERVICE_ACCOUNT_EMAIL' | 'GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY', string>
>;

const PRIVATE_KEY_HEADER = '-----BEGIN PRIVATE KEY-----';

/**
 * Учётные данные сервисного аккаунта из env: `GOOGLE_SERVICE_ACCOUNT_EMAIL` (поле `client_email` JSON-ключа)
 * и `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (поле `private_key`; переносы строк можно записать как `\n`).
 * Содержимое ключа в тексты ошибок не попадает.
 */
export function serviceAccountCredentials(env: ServiceAccountEnv = process.env): ServiceAccountCredentials {
    const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
    const rawKey = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();
    const missing = [
        email ? undefined : 'GOOGLE_SERVICE_ACCOUNT_EMAIL',
        rawKey ? undefined : 'GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY',
    ].filter((name) => name !== undefined);
    if (!email || !rawKey) throw new Error(`Не заданы ${missing.join(', ')} (backend/.env)`);

    const privateKey = rawKey.replace(/\\n/g, '\n').trim();
    if (!privateKey.startsWith(PRIVATE_KEY_HEADER)) {
        throw new Error(`GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY должен начинаться с «${PRIVATE_KEY_HEADER}»`);
    }
    return { email, privateKey };
}

/** Токен сервисного аккаунта: клиент JWT создаётся явно, без автоопределения типа учётных данных. */
export function serviceAccountTokenProvider(env: ServiceAccountEnv = process.env): TokenProvider {
    const { email, privateKey } = serviceAccountCredentials(env);
    const client = new google.auth.JWT({ email, key: privateKey, scopes: GOOGLE_SCOPES });
    return async () => {
        const { token } = await client.getAccessToken();
        if (!token) throw new Error('Сервисный аккаунт не выдал access-токен');
        return token;
    };
}
