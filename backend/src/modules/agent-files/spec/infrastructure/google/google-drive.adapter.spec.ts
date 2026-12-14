/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/explicit-function-return-type, @typescript-eslint/restrict-template-expressions -- двойники Google API */
import { describe, expect, it } from 'vitest';
import { RemoteAccessDeniedError } from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { DocumentTemplate } from '../../../domain/google/document-template';
import { RemoteFileId } from '../../../domain/google/remote-file-id';
import {
    GoogleDriveAdapter,
    type DriveClient,
} from '../../../infrastructure/google/google-drive.adapter';

interface Call {
    method: string;
    params: Record<string, any>;
}

const DOC_MIME = 'application/vnd.google-apps.document';

function fakeDrive(overrides: Partial<Record<string, (params: any) => any>> = {}) {
    const calls: Call[] = [];
    const record =
        (method: string, fallback: (params: any) => any) =>
        (params: Record<string, any>, options?: unknown) => {
            calls.push({ method, params: { ...params, __options: options } });
            return Promise.resolve((overrides[method] ?? fallback)(params));
        };
    const fileData = {
        id: 'file1',
        name: 'Doc',
        mimeType: DOC_MIME,
        version: '7',
        webViewLink: 'https://docs.google.com/document/d/file1/edit',
        appProperties: { synergyThreadId: 't1', synergyUserId: 'u1', synergyKind: 'document' },
    };
    const client = {
        files: {
            create: record('files.create', () => ({ data: fileData })),
            copy: record('files.copy', () => ({ data: fileData })),
            update: record('files.update', () => ({ data: fileData })),
            get: record('files.get', () => ({ data: fileData })),
            list: record('files.list', () => ({ data: { files: [fileData] } })),
            export: record('files.export', () => ({ data: new Uint8Array([1, 2, 3]).buffer })),
            delete: record('files.delete', () => ({ data: {} })),
        },
        permissions: { create: record('permissions.create', () => ({ data: {} })) },
    } as unknown as DriveClient;
    return { client, calls };
}

const binding = ChatBinding.of({ threadId: 't1', userId: 'u1', kind: 'document' });
const noRetry = { maxRetries: 0, sleep: () => Promise.resolve() };

function adapter(
    client: DriveClient,
    extra: Partial<ConstructorParameters<typeof GoogleDriveAdapter>[0]> = {},
) {
    return new GoogleDriveAdapter({
        drive: client,
        sharedDriveId: 'drive1',
        folderId: null,
        retry: noRetry,
        accessToken: () => Promise.resolve('tok'),
        ...extra,
    });
}

describe('GoogleDriveAdapter create/copy', () => {
    it('createFromContent converts into a Google file in the shared drive with appProperties', async () => {
        const { client, calls } = fakeDrive();

        const file = await adapter(client).createFromContent({
            title: 'Отчёт',
            kind: 'document',
            content: Buffer.from('<p>x</p>'),
            contentMime: 'text/html',
            binding,
        });

        const call = calls[0];
        expect(call.method).toBe('files.create');
        expect(call.params.supportsAllDrives).toBe(true);
        expect(call.params.requestBody).toMatchObject({
            name: 'Отчёт',
            mimeType: DOC_MIME,
            parents: ['drive1'],
            appProperties: binding.toAppProperties(),
        });
        expect(call.params.media.mimeType).toBe('text/html');
        expect(call.params.media.body).toBeDefined();
        expect(file.id).toBe('file1');
        expect(file.version).toBe(7);
        expect(file.kind).toBe('document');
        expect(file.binding?.threadId).toBe('t1');
    });

    it('puts files into folderId when it is configured', async () => {
        const { client, calls } = fakeDrive();

        await adapter(client, { folderId: 'folder9' }).createEmpty({
            title: 'T',
            kind: 'spreadsheet',
            binding,
        });

        expect(calls[0].params.requestBody.parents).toEqual(['folder9']);
        expect(calls[0].params.requestBody.mimeType).toBe(
            'application/vnd.google-apps.spreadsheet',
        );
        expect(calls[0].params.media).toBeUndefined();
        expect(calls[0].params.supportsAllDrives).toBe(true);
    });

    it('copyTemplate copies into folderId ?? sharedDriveId with appProperties', async () => {
        const { client, calls } = fakeDrive();
        const template = DocumentTemplate.of({
            key: 'tpl',
            kind: 'document',
            fileId: 'tplFile',
            title: 'Шаблон',
            purpose: 'p',
        });

        await adapter(client).copyTemplate({ template, title: 'Копия', binding });

        expect(calls[0].method).toBe('files.copy');
        expect(calls[0].params.fileId).toBe('tplFile');
        expect(calls[0].params.supportsAllDrives).toBe(true);
        expect(calls[0].params.requestBody).toMatchObject({
            name: 'Копия',
            parents: ['drive1'],
            appProperties: binding.toAppProperties(),
        });
    });

    it('replaceContent calls files.update with media and keeps the file id', async () => {
        const { client, calls } = fakeDrive();

        await adapter(client).replaceContent({
            id: RemoteFileId.of('file1'),
            content: Buffer.from('<p>new</p>'),
            contentMime: 'text/html',
        });

        expect(calls[0].method).toBe('files.update');
        expect(calls[0].params.fileId).toBe('file1');
        expect(calls[0].params.media.mimeType).toBe('text/html');
        expect(calls[0].params.supportsAllDrives).toBe(true);
    });
});

describe('GoogleDriveAdapter get/list', () => {
    it('get reads version, webViewLink and appProperties', async () => {
        const { client, calls } = fakeDrive();

        const file = await adapter(client).get(RemoteFileId.of('file1'));

        const fields = String(calls[0].params.fields);
        expect(fields).toContain('version');
        expect(fields).toContain('webViewLink');
        expect(fields).toContain('appProperties');
        expect(calls[0].params.supportsAllDrives).toBe(true);
        expect(file.webViewLink).toContain('docs.google.com');
        expect(file.binding?.userId).toBe('u1');
    });

    it('listBound queries appProperties of the thread within the shared drive', async () => {
        const { client, calls } = fakeDrive();

        const files = await adapter(client).listBound("t'1");

        const params = calls[0].params;
        expect(params.q).toContain("appProperties has { key='synergyThreadId' and value='t\\'1' }");
        expect(params.q).toContain('trashed = false');
        expect(params.corpora).toBe('drive');
        expect(params.driveId).toBe('drive1');
        expect(params.includeItemsFromAllDrives).toBe(true);
        expect(params.supportsAllDrives).toBe(true);
        expect(files).toHaveLength(1);
    });

    it('listBound follows pagination', async () => {
        let page = 0;
        const { client, calls } = fakeDrive({
            'files.list': () => {
                page += 1;
                return {
                    data: {
                        files: [{ id: `f${page}`, name: 'n', mimeType: DOC_MIME, version: '1' }],
                        nextPageToken: page === 1 ? 'next' : undefined,
                    },
                };
            },
        });

        const files = await adapter(client).listBound('t1');

        expect(files.map((f) => f.id)).toEqual(['f1', 'f2']);
        expect(calls[1].params.pageToken).toBe('next');
    });
});

describe('GoogleDriveAdapter export', () => {
    it('exports with the MIME of the format via files.export', async () => {
        const { client, calls } = fakeDrive();

        const out = await adapter(client).export({ id: RemoteFileId.of('file1'), format: 'docx' });

        expect(calls[0].method).toBe('files.export');
        expect(calls[0].params.fileId).toBe('file1');
        expect(calls[0].params.mimeType).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        expect(calls[0].params.__options).toMatchObject({ responseType: 'arraybuffer' });
        expect([...out]).toEqual([1, 2, 3]);
    });

    it('exports a spreadsheet to PDF through the docs.google.com URL with the JWT token', async () => {
        const { client, calls } = fakeDrive({
            'files.get': () => ({
                data: {
                    id: 's1',
                    name: 'S',
                    mimeType: 'application/vnd.google-apps.spreadsheet',
                    version: '2',
                },
            }),
        });
        const requests: { url: string; init: any }[] = [];
        const fetchFn = ((url: string, init: any) => {
            requests.push({ url, init });
            return Promise.resolve(new Response(new Uint8Array([9, 8]), { status: 200 }));
        }) as unknown as typeof fetch;

        const out = await adapter(client, { fetchFn }).export({
            id: RemoteFileId.of('s1'),
            format: 'pdf',
            sheetGid: 55,
        });

        expect(requests).toHaveLength(1);
        expect(requests[0].url).toBe(
            'https://docs.google.com/spreadsheets/d/s1/export?format=pdf&gid=55&fitw=true&gridlines=false',
        );
        expect(requests[0].init.headers.Authorization).toBe('Bearer tok');
        expect([...out]).toEqual([9, 8]);
        expect(calls.some((c) => c.method === 'files.export')).toBe(false);
    });

    it('maps an HTTP failure of the spreadsheet PDF export', async () => {
        const { client } = fakeDrive({
            'files.get': () => ({
                data: {
                    id: 's1',
                    name: 'S',
                    mimeType: 'application/vnd.google-apps.spreadsheet',
                    version: '2',
                },
            }),
        });
        const fetchFn = (() =>
            Promise.resolve(new Response('no', { status: 403 }))) as unknown as typeof fetch;

        await expect(
            adapter(client, { fetchFn }).export({ id: RemoteFileId.of('s1'), format: 'pdf' }),
        ).rejects.toMatchObject({ name: expect.any(String), message: expect.any(String) });
    });
});

describe('GoogleDriveAdapter permissions and temporary files', () => {
    it('grantWriter creates a writer permission for a user without notification', async () => {
        const { client, calls } = fakeDrive();

        await adapter(client).grantWriter({ id: RemoteFileId.of('file1'), email: 'a@b.ru' });

        expect(calls[0].method).toBe('permissions.create');
        expect(calls[0].params).toMatchObject({
            fileId: 'file1',
            sendNotificationEmail: false,
            supportsAllDrives: true,
            requestBody: { role: 'writer', type: 'user', emailAddress: 'a@b.ru' },
        });
    });

    it('grantWriter treats an already existing permission as success', async () => {
        const { client } = fakeDrive({
            'permissions.create': () => {
                throw Object.assign(new Error('Permission already exists'), { code: 409 });
            },
        });

        await expect(
            adapter(client).grantWriter({ id: RemoteFileId.of('file1'), email: 'a@b.ru' }),
        ).resolves.toBeUndefined();
    });

    it('grantWriter maps a 400 refusal to RemoteAccessDeniedError', async () => {
        const { client } = fakeDrive({
            'permissions.create': () => {
                throw Object.assign(new Error('bad'), { code: 400 });
            },
        });

        await expect(
            adapter(client).grantWriter({ id: RemoteFileId.of('file1'), email: 'a@b.ru' }),
        ).rejects.toThrow(RemoteAccessDeniedError);
    });

    it('grantWriter propagates unexpected failures', async () => {
        const { client } = fakeDrive({
            'permissions.create': () => {
                throw new Error('bad');
            },
        });

        await expect(
            adapter(client).grantWriter({ id: RemoteFileId.of('file1'), email: 'a@b.ru' }),
        ).rejects.toThrow('bad');
    });

    it('uploadTemporaryImage uploads the image and returns its id and download url', async () => {
        const { client, calls } = fakeDrive({
            'files.create': () => ({ data: { id: 'img1' } }),
        });

        const result = await adapter(client).uploadTemporaryImage({
            name: 'p.png',
            content: Buffer.from([1]),
            mime: 'image/png',
        });

        expect(calls[0].method).toBe('files.create');
        expect(calls[0].params.requestBody).toMatchObject({ name: 'p.png', parents: ['drive1'] });
        expect(calls[0].params.media.mimeType).toBe('image/png');
        expect(calls[0].params.supportsAllDrives).toBe(true);
        expect(result.id).toBe('img1');
        expect(result.url).toBe('https://drive.google.com/uc?export=download&id=img1');
        expect(calls.some((c) => c.method === 'permissions.create')).toBe(true);
    });

    it('deleteFile deletes the file with supportsAllDrives', async () => {
        const { client, calls } = fakeDrive();

        await adapter(client).deleteFile(RemoteFileId.of('img1'));

        expect(calls[0].method).toBe('files.delete');
        expect(calls[0].params).toMatchObject({ fileId: 'img1', supportsAllDrives: true });
    });
});
