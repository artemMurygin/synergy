import { isAbsolute, resolve } from 'node:path';
import { google } from 'googleapis';

/** Права сервисного аккаунта: чтение книг-источников и запись в сводную таблицу. */
export const GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.readonly',
];

/** Источник access-токена Google: ключ сервисного аккаунта или подставной в тестах. */
export type TokenProvider = () => Promise<string>;

/**
 * Токен по ключу сервисного аккаунта из env `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` (путь к JSON; относительный —
 * от папки backend). Содержимое ключа не логируется.
 */
export function serviceAccountTokenProvider(
    keyFile = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE,
    baseDir = process.cwd(),
): TokenProvider {
    if (!keyFile) throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY_FILE не задан (backend/.env)');
    const auth = new google.auth.GoogleAuth({
        keyFile: isAbsolute(keyFile) ? keyFile : resolve(baseDir, keyFile),
        scopes: GOOGLE_SCOPES,
    });
    return async () => {
        const token = await auth.getAccessToken();
        if (!token) throw new Error('Сервисный аккаунт не выдал access-токен');
        return token;
    };
}
