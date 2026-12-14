import { auth } from 'googleapis/build/src/apis/drive';
import { docs, type docs_v1 } from 'googleapis/build/src/apis/docs';
import { drive, type drive_v3 } from 'googleapis/build/src/apis/drive';
import { sheets, type sheets_v4 } from 'googleapis/build/src/apis/sheets';
import { slides, type slides_v1 } from 'googleapis/build/src/apis/slides';

export const GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/presentations',
] as const;

export interface GoogleJwtParams {
    email: string;
    key: string;
    scopes: string[];
}

/** Минимум от JWT-клиента, нужный адаптерам. */
export interface GoogleAuthClient {
    getAccessToken(): Promise<{ token?: string | null } | string | null | undefined>;
}

export interface GoogleApiClientsOptions {
    clientEmail: string;
    /** Переносы строк допускаются как в ключе, так и экранированными `\\n`. */
    privateKey: string;
    createJwt?: (params: GoogleJwtParams) => GoogleAuthClient;
}

/** Один JWT-клиент сервисного аккаунта и ленивые клиенты Drive/Docs/Sheets/Slides. */
export class GoogleApiClients {
    private jwt: GoogleAuthClient | null = null;
    private driveClient: drive_v3.Drive | null = null;
    private docsClient: docs_v1.Docs | null = null;
    private sheetsClient: sheets_v4.Sheets | null = null;
    private slidesClient: slides_v1.Slides | null = null;

    constructor(private readonly options: GoogleApiClientsOptions) {}

    get auth(): GoogleAuthClient {
        if (this.jwt === null) {
            const params: GoogleJwtParams = {
                email: this.options.clientEmail.trim(),
                key: this.options.privateKey.replaceAll('\\n', '\n'),
                scopes: [...GOOGLE_SCOPES],
            };
            this.jwt =
                this.options.createJwt?.(params) ??
                new auth.JWT({
                    email: params.email,
                    key: params.key,
                    scopes: params.scopes,
                });
        }
        return this.jwt;
    }

    get drive(): drive_v3.Drive {
        return (this.driveClient ??= drive({ version: 'v3', auth: this.auth as never }));
    }
    get docs(): docs_v1.Docs {
        return (this.docsClient ??= docs({ version: 'v1', auth: this.auth as never }));
    }
    get sheets(): sheets_v4.Sheets {
        return (this.sheetsClient ??= sheets({ version: 'v4', auth: this.auth as never }));
    }
    get slides(): slides_v1.Slides {
        return (this.slidesClient ??= slides({ version: 'v1', auth: this.auth as never }));
    }

    /** Токен для прямых HTTP-запросов (PDF-экспорт листа). */
    async accessToken(): Promise<string> {
        const result = await this.auth.getAccessToken();
        const token = typeof result === 'string' ? result : result?.token;
        if (token === undefined || token === null || token === '')
            throw new Error('Не удалось получить токен сервисного аккаунта Google');
        return token;
    }
}
