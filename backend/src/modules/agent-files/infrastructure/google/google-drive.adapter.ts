import { Readable } from 'node:stream';
import type { drive_v3 } from 'googleapis/build/src/apis/drive';
import { RemoteAccessDeniedError, RemoteServiceUnavailableError } from '../../domain/errors';
import { ChatBinding } from '../../domain/google/chat-binding';
import type { DocumentTemplate } from '../../domain/google/document-template';
import { GoogleFile } from '../../domain/google/google-file';
import { GoogleFileKind, type ExportFormat } from '../../domain/google/google-file-kind';
import { RemoteFileId } from '../../domain/google/remote-file-id';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import {
    GOOGLE_EXPENSIVE_READS,
    httpStatusOf,
    withGoogleRetry,
    type GoogleRetryOptions,
} from './google-retry';

/** Часть `drive_v3.Drive`, которую использует адаптер. */
export type DriveClient = Pick<drive_v3.Drive, 'files' | 'permissions'>;

export interface GoogleDriveAdapterOptions {
    drive: DriveClient;
    sharedDriveId: string;
    folderId: string | null;
    retry: GoogleRetryOptions;
    /** Токен JWT для прямого PDF-экспорта листов. */
    accessToken: () => Promise<string>;
    fetchFn?: typeof fetch;
}

const FILE_FIELDS = 'id,name,mimeType,version,webViewLink,appProperties';
const LIST_FIELDS = `nextPageToken,files(${FILE_FIELDS})`;
const THREAD_KEY = 'synergyThreadId';

/** Адаптер Google Drive общего диска: все вызовы с `supportsAllDrives`. */
export class GoogleDriveAdapter extends GoogleDrivePort {
    constructor(private readonly options: GoogleDriveAdapterOptions) {
        super();
    }

    private get parent(): string {
        return this.options.folderId ?? this.options.sharedDriveId;
    }

    private call<T>(action: () => Promise<T>): Promise<T> {
        return withGoogleRetry(action, this.options.retry);
    }

    async createFromContent(input: {
        title: string;
        kind: GoogleFileKind;
        content: Buffer;
        contentMime: string;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        const response = await this.call(() =>
            this.options.drive.files.create({
                requestBody: {
                    name: input.title,
                    mimeType: GoogleFileKind.googleMime(input.kind),
                    parents: [this.parent],
                    appProperties: input.binding.toAppProperties(),
                },
                media: { mimeType: input.contentMime, body: Readable.from([input.content]) },
                fields: FILE_FIELDS,
                supportsAllDrives: true,
            }),
        );
        return toFile(response.data, input.kind);
    }

    async createEmpty(input: {
        title: string;
        kind: GoogleFileKind;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        const response = await this.call(() =>
            this.options.drive.files.create({
                requestBody: {
                    name: input.title,
                    mimeType: GoogleFileKind.googleMime(input.kind),
                    parents: [this.parent],
                    appProperties: input.binding.toAppProperties(),
                },
                fields: FILE_FIELDS,
                supportsAllDrives: true,
            }),
        );
        return toFile(response.data, input.kind);
    }

    async copyTemplate(input: {
        template: DocumentTemplate;
        title: string;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        const response = await this.call(() =>
            this.options.drive.files.copy({
                fileId: input.template.fileId,
                requestBody: {
                    name: input.title,
                    parents: [this.parent],
                    appProperties: input.binding.toAppProperties(),
                },
                fields: FILE_FIELDS,
                supportsAllDrives: true,
            }),
        );
        return toFile(response.data, input.template.kind);
    }

    async replaceContent(input: {
        id: RemoteFileId;
        content: Buffer;
        contentMime: string;
    }): Promise<GoogleFile> {
        const response = await this.call(() =>
            this.options.drive.files.update({
                fileId: input.id,
                media: { mimeType: input.contentMime, body: Readable.from([input.content]) },
                fields: FILE_FIELDS,
                supportsAllDrives: true,
            }),
        );
        return toFile(response.data);
    }

    async get(id: RemoteFileId): Promise<GoogleFile> {
        const response = await this.call(() =>
            this.options.drive.files.get({
                fileId: id,
                fields: FILE_FIELDS,
                supportsAllDrives: true,
            }),
        );
        return toFile(response.data);
    }

    async listBound(threadId: string): Promise<GoogleFile[]> {
        const q =
            `appProperties has { key='${THREAD_KEY}' and value='${escapeQuery(threadId)}' }` +
            ' and trashed = false';
        const files: GoogleFile[] = [];
        let pageToken: string | undefined;
        do {
            const token = pageToken;
            const response = await this.call(() =>
                this.options.drive.files.list({
                    q,
                    corpora: 'drive',
                    driveId: this.options.sharedDriveId,
                    includeItemsFromAllDrives: true,
                    supportsAllDrives: true,
                    fields: LIST_FIELDS,
                    pageSize: 100,
                    pageToken: token,
                }),
            );
            for (const item of response.data.files ?? []) files.push(toFile(item));
            pageToken = response.data.nextPageToken ?? undefined;
        } while (pageToken !== undefined && pageToken !== '');
        return files;
    }

    async export(input: {
        id: RemoteFileId;
        format: ExportFormat;
        sheetGid?: number;
    }): Promise<Buffer> {
        return GOOGLE_EXPENSIVE_READS.run(async () => {
            if (input.format === 'pdf') {
                const meta = await this.get(input.id);
                if (meta.kind === 'spreadsheet')
                    return this.exportSpreadsheetPdf(input.id, input.sheetGid);
            }
            const response = await this.call(() =>
                this.options.drive.files.export(
                    { fileId: input.id, mimeType: GoogleFileKind.exportMime(input.format) },
                    { responseType: 'arraybuffer' },
                ),
            );
            return Buffer.from(response.data as ArrayBuffer);
        });
    }

    private async exportSpreadsheetPdf(id: RemoteFileId, gid?: number): Promise<Buffer> {
        const params = new URLSearchParams({ format: 'pdf' });
        if (gid !== undefined) params.set('gid', String(gid));
        params.set('fitw', 'true');
        params.set('gridlines', 'false');
        const url = `https://docs.google.com/spreadsheets/d/${id}/export?${params.toString()}`;
        const doFetch = this.options.fetchFn ?? fetch;
        return this.call(async () => {
            const token = await this.options.accessToken();
            const response = await doFetch(url, { headers: { Authorization: `Bearer ${token}` } });
            if (!response.ok)
                throw Object.assign(new Error('pdf export failed'), { code: response.status });
            return Buffer.from(await response.arrayBuffer());
        });
    }

    async grantWriter(input: { id: RemoteFileId; email: string }): Promise<void> {
        await this.call(async () => {
            try {
                await this.options.drive.permissions.create({
                    fileId: input.id,
                    sendNotificationEmail: false,
                    supportsAllDrives: true,
                    requestBody: { role: 'writer', type: 'user', emailAddress: input.email },
                });
            } catch (error) {
                if (isAlreadyShared(error)) return;
                // 400 (почта не Google-аккаунта, запрет внешнего доступа): отказ Google, не сбой.
                if (httpStatusOf(error) === 400)
                    throw new RemoteAccessDeniedError('Google не принял адрес для выдачи доступа');
                throw error;
            }
        });
    }

    async uploadTemporaryImage(input: {
        name: string;
        content: Buffer;
        mime: string;
    }): Promise<{ id: RemoteFileId; url: string }> {
        const response = await this.call(() =>
            this.options.drive.files.create({
                requestBody: { name: input.name, parents: [this.parent] },
                media: { mimeType: input.mime, body: Readable.from([input.content]) },
                fields: 'id',
                supportsAllDrives: true,
            }),
        );
        const id = RemoteFileId.of(response.data.id ?? '');
        try {
            // Slides подтягивает картинку по URL без авторизации; файл временный и удаляется после вставки.
            await this.call(() =>
                this.options.drive.permissions.create({
                    fileId: id,
                    supportsAllDrives: true,
                    requestBody: { role: 'reader', type: 'anyone' },
                }),
            );
        } catch (error) {
            await this.deleteFile(id).catch(() => undefined);
            throw error;
        }
        return { id, url: `https://drive.google.com/uc?export=download&id=${id}` };
    }

    async deleteFile(id: RemoteFileId): Promise<void> {
        await this.call(() =>
            this.options.drive.files.delete({ fileId: id, supportsAllDrives: true }),
        );
    }
}

function escapeQuery(value: string): string {
    return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

function isAlreadyShared(error: unknown): boolean {
    if (httpStatusOf(error) === 409) return true;
    return error instanceof Error && /already (exists|has)/i.test(error.message);
}

const KIND_BY_MIME = new Map<string, GoogleFileKind>(
    GoogleFileKind.values.map((kind) => [GoogleFileKind.googleMime(kind), kind]),
);

function toFile(data: drive_v3.Schema$File, fallbackKind?: GoogleFileKind): GoogleFile {
    const appProperties = data.appProperties ?? null;
    const binding = ChatBinding.fromAppProperties(appProperties);
    const kind = KIND_BY_MIME.get(data.mimeType ?? '') ?? binding?.kind ?? fallbackKind;
    if (kind === undefined)
        throw new RemoteServiceUnavailableError('Файл Google неподдерживаемого вида');
    if (data.id === undefined || data.id === null || data.id === '')
        throw new RemoteAccessDeniedError('Google не вернул идентификатор файла');
    return GoogleFile.of({
        id: RemoteFileId.of(data.id),
        kind,
        title: data.name ?? '',
        binding,
        version: Number(data.version ?? 0),
        webViewLink: data.webViewLink ?? '',
    });
}
