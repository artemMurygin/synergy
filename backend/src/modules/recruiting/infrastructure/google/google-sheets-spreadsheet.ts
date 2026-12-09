import { google } from 'googleapis';
import { SheetAccessDeniedError, SheetNotFoundError } from '../../domain/errors';
import {
    type SheetDescription,
    type SheetRow,
    SpreadsheetPort,
} from '../../domain/ports/spreadsheet.port';
import { type SheetLink } from '../../domain/sheet-link';
import { type SheetTarget } from '../../domain/sheet-target';

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];
const LINK_HEADER = 'Ссылка';
const SUMMARY_HEADER = 'Саммари';

interface ValuesResponse {
    data: { values?: unknown[][] | null };
}

/** Минимальная часть `sheets_v4.Sheets`, которую использует адаптер. */
export interface SheetsClient {
    spreadsheets: {
        get(params: { spreadsheetId: string; fields: string }): Promise<{
            data: {
                sheets?: { properties?: { sheetId?: number | null; title?: string | null } }[];
            };
        }>;
        values: {
            get(params: { spreadsheetId: string; range: string }): Promise<ValuesResponse>;
            batchUpdate(params: {
                spreadsheetId: string;
                requestBody: {
                    valueInputOption: 'RAW';
                    data: { range: string; values: string[][] }[];
                };
            }): Promise<unknown>;
            append(params: {
                spreadsheetId: string;
                range: string;
                valueInputOption: 'RAW';
                insertDataOption: 'INSERT_ROWS';
                requestBody: { values: string[][] };
            }): Promise<unknown>;
        };
    };
}

export interface GoogleSheetsSpreadsheetOptions {
    /** Содержимое JSON-ключа сервисного аккаунта (`GOOGLE_SERVICE_ACCOUNT_JSON`). */
    serviceAccountJson: string | undefined;
    createClient?: (credentials: ServiceAccountKey) => SheetsClient;
}

interface ServiceAccountKey {
    client_email: string;
    private_key: string;
}

export class GoogleSheetsSpreadsheet extends SpreadsheetPort {
    private readonly key: ServiceAccountKey | null;
    private client: SheetsClient | null = null;

    constructor(private readonly options: GoogleSheetsSpreadsheetOptions) {
        super();
        this.key = parseKey(options.serviceAccountJson);
    }

    serviceAccountEmail(): string | null {
        return this.key?.client_email ?? null;
    }

    async describeSheet(link: SheetLink): Promise<SheetDescription> {
        return this.guard(async () => {
            const client = this.getClient();
            const meta = await client.spreadsheets.get({
                spreadsheetId: link.spreadsheetId,
                fields: 'sheets.properties',
            });
            const sheets = (meta.data.sheets ?? []).flatMap((sheet) =>
                typeof sheet.properties?.sheetId === 'number'
                    ? [{ sheetId: sheet.properties.sheetId, title: sheet.properties.title ?? '' }]
                    : [],
            );
            const found =
                link.gid === null ? sheets[0] : sheets.find((sheet) => sheet.sheetId === link.gid);
            if (found === undefined) {
                throw new SheetNotFoundError('Лист таблицы не найден');
            }
            const row = await client.spreadsheets.values.get({
                spreadsheetId: link.spreadsheetId,
                range: `${quoteSheet(found.title)}!1:1`,
            });
            return {
                spreadsheetId: link.spreadsheetId,
                sheetId: found.sheetId,
                sheetTitle: found.title,
                headerRow: (row.data.values?.[0] ?? []).map(String),
            };
        });
    }

    async readColumn(target: SheetTarget, column: string): Promise<string[]> {
        return this.guard(async () => {
            const response = await this.getClient().spreadsheets.values.get({
                spreadsheetId: target.spreadsheetId,
                range: `${quoteSheet(target.sheetTitle)}!${column}:${column}`,
            });
            return (response.data.values ?? []).map((row) => cellText(row[0]));
        });
    }

    async writeHeaders(target: SheetTarget): Promise<void> {
        await this.guard(async () => {
            const sheet = quoteSheet(target.sheetTitle);
            await this.getClient().spreadsheets.values.batchUpdate({
                spreadsheetId: target.spreadsheetId,
                requestBody: {
                    valueInputOption: 'RAW',
                    data: [
                        { range: `${sheet}!${target.linkColumn}1`, values: [[LINK_HEADER]] },
                        { range: `${sheet}!${target.summaryColumn}1`, values: [[SUMMARY_HEADER]] },
                    ],
                },
            });
        });
    }

    async appendRows(target: SheetTarget, rows: SheetRow[]): Promise<void> {
        if (rows.length === 0) return;
        await this.guard(async () => {
            const linkIndex = columnIndex(target.linkColumn);
            const summaryIndex = columnIndex(target.summaryColumn);
            const first = Math.min(linkIndex, summaryIndex);
            const last = Math.max(linkIndex, summaryIndex);
            const firstLetters = columnLetters(first);
            const lastLetters = columnLetters(last);
            const values = rows.map((row) => {
                const cells = Array.from({ length: last - first + 1 }, () => '');
                cells[linkIndex - first] = row.link;
                cells[summaryIndex - first] = row.summary;
                return cells;
            });
            await this.getClient().spreadsheets.values.append({
                spreadsheetId: target.spreadsheetId,
                range: `${quoteSheet(target.sheetTitle)}!${firstLetters}:${lastLetters}`,
                valueInputOption: 'RAW',
                insertDataOption: 'INSERT_ROWS',
                requestBody: { values },
            });
        });
    }

    private getClient(): SheetsClient {
        if (this.client !== null) return this.client;
        if (this.key === null) {
            throw new SheetAccessDeniedError(null);
        }
        this.client =
            this.options.createClient?.(this.key) ??
            google.sheets({
                version: 'v4',
                auth: new google.auth.JWT({
                    email: this.key.client_email,
                    key: this.key.private_key,
                    scopes: SCOPES,
                }),
            });
        return this.client;
    }

    private async guard<T>(action: () => Promise<T>): Promise<T> {
        try {
            return await action();
        } catch (error) {
            const status = httpStatus(error);
            if (status === 403) throw new SheetAccessDeniedError(this.serviceAccountEmail());
            if (status === 404) throw new SheetNotFoundError('Таблица не найдена');
            throw error;
        }
    }
}

function parseKey(json: string | undefined): ServiceAccountKey | null {
    if (json === undefined || json.trim() === '') return null;
    try {
        const parsed = JSON.parse(json) as Partial<ServiceAccountKey>;
        if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') {
            return null;
        }
        return { client_email: parsed.client_email, private_key: parsed.private_key };
    } catch {
        return null;
    }
}

function httpStatus(error: unknown): number | null {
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

function quoteSheet(title: string): string {
    return `'${title.replace(/'/g, "''")}'`;
}

function columnIndex(letters: string): number {
    return letters.split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

function columnLetters(index: number): string {
    let n = index + 1;
    let out = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        out = String.fromCharCode(65 + rem) + out;
        n = Math.floor((n - 1) / 26);
    }
    return out;
}

function cellText(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return '';
}
