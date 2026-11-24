import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { FileNotFoundError } from '../../files/application/errors';
import type { FindOwnedFilesUseCase } from '../../files/application/find-owned-files.use-case';
import type { OpenFileForProcessingUseCase } from '../../files/application/open-file-for-processing.use-case';
import type { StoredFileView } from '../../files/application/stored-file-view';
import type { StoreGeneratedFileUseCase } from '../../files/application/store-generated-file.use-case';
import { FileGoneError } from '../../files/domain/errors';
import { UserFilesAdapter } from './user-files.adapter';

const view = (over: Partial<StoredFileView> = {}): StoredFileView => ({
    id: 'f1',
    name: 'a.xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'document',
    sizeBytes: 10,
    status: 'active',
    awaitingProcessing: false,
    uploadedAt: new Date(),
    expiresAt: null,
    deletedAt: null,
    pinned: false,
    ...over,
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const find = { execute: vi.fn() };
    const open = { execute: vi.fn() };
    const store = { execute: vi.fn() };
    const adapter = new UserFilesAdapter(
        find as unknown as FindOwnedFilesUseCase,
        open as unknown as OpenFileForProcessingUseCase,
        store as unknown as StoreGeneratedFileUseCase,
    );
    return { adapter, find, open, store };
}

describe('UserFilesAdapter', () => {
    it('finds an own file and maps it to a ref', async () => {
        const { adapter, find } = setup();
        find.execute.mockResolvedValue([view()]);

        const result = await adapter.findOwned('u1', 'f1');

        expect(find.execute).toHaveBeenCalledWith({ ownerId: 'u1', fileIds: ['f1'] });
        expect(result).toEqual({
            status: 'found',
            file: {
                id: 'f1',
                name: 'a.xlsx',
                mediaType: view().mediaType,
                kind: 'document',
                sizeBytes: 10,
            },
        });
    });

    it('treats a foreign and a missing file the same way', async () => {
        const { adapter, find } = setup();
        find.execute.mockRejectedValue(new FileNotFoundError('f1'));

        expect(await adapter.findOwned('u1', 'f1')).toEqual({ status: 'not_found' });
    });

    it('reports a deleted file as expired', async () => {
        const { adapter, find } = setup();
        find.execute.mockRejectedValue(new FileGoneError('f1'));

        expect(await adapter.findOwned('u1', 'f1')).toEqual({ status: 'expired' });
    });

    it('rethrows unexpected errors', async () => {
        const { adapter, find } = setup();
        find.execute.mockRejectedValue(new Error('db down'));

        await expect(adapter.findOwned('u1', 'f1')).rejects.toThrow('db down');
    });

    it('opens the content as a buffer', async () => {
        const { adapter, open } = setup();
        open.execute.mockResolvedValue({
            stream: Readable.from([Buffer.from('ab'), Buffer.from('cd')]),
            contentType: 'text/plain',
            sizeBytes: 4,
        });

        expect((await adapter.open('f1'))?.toString()).toBe('abcd');
    });

    it('returns null when the file is unavailable', async () => {
        const { adapter, open } = setup();
        open.execute.mockResolvedValue(null);

        expect(await adapter.open('f1')).toBeNull();
    });

    it('saves a document and returns its ref', async () => {
        const { adapter, store } = setup();
        store.execute.mockResolvedValue(view({ id: 'new', name: 'out.xlsx', sizeBytes: 3 }));
        const buffer = Buffer.from('xyz');

        const ref = await adapter.saveDocument({
            ownerId: 'u1',
            name: 'out.xlsx',
            mediaType: view().mediaType,
            buffer,
        });

        expect(store.execute).toHaveBeenCalledWith({
            ownerId: 'u1',
            name: 'out.xlsx',
            mediaType: view().mediaType,
            buffer,
        });
        expect(ref).toMatchObject({ id: 'new', name: 'out.xlsx', kind: 'document', sizeBytes: 3 });
    });
});
