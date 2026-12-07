import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { FileNotFoundError } from '../../../files/application/errors';
import type { FindOwnedFilesUseCase } from '../../../files/application/find-owned-files.use-case';
import type { GetFileUseCase } from '../../../files/application/get-file.use-case';
import type { OpenFileForProcessingUseCase } from '../../../files/application/open-file-for-processing.use-case';
import type { StoredFileView } from '../../../files/application/stored-file-view';
import { FileGoneError } from '../../../files/domain/errors';
import { ChatFiles } from '../../infrastructure/chat-files';

const OWNER = 'user-1';

function view(id: string, overrides: Partial<StoredFileView> = {}): StoredFileView {
    return {
        id,
        name: `${id}.pdf`,
        mediaType: 'application/pdf',
        kind: 'document',
        sizeBytes: 100,
        status: 'active',
        awaitingProcessing: false,
        uploadedAt: new Date('2026-03-01T10:00:00.000Z'),
        expiresAt: null,
        deletedAt: null,
        pinned: false,
        ...overrides,
    } as StoredFileView;
}

function setup(files: Record<string, StoredFileView | 'foreign'>, opened = null as unknown) {
    const findOwnedFiles = {
        execute: vi.fn(async ({ ownerId, fileIds }: { ownerId: string; fileIds: string[] }) => {
            const out: StoredFileView[] = [];
            for (const id of fileIds) {
                const f = files[id];
                if (f === undefined || f === 'foreign') throw new FileNotFoundError(id);
                if (f.status === 'deleted') throw new FileGoneError(id);
                out.push(f);
            }
            void ownerId;
            return out;
        }),
    };
    const getFile = {
        execute: vi.fn(async ({ fileId }: { ownerId: string; fileId: string }) => {
            const f = files[fileId];
            if (f === undefined || f === 'foreign') throw new FileNotFoundError(fileId);
            return f;
        }),
    };
    const open = { execute: vi.fn(async () => opened) };
    const adapter = new ChatFiles(
        findOwnedFiles as unknown as FindOwnedFilesUseCase,
        getFile as unknown as GetFileUseCase,
        open as unknown as OpenFileForProcessingUseCase,
    );
    return { adapter, findOwnedFiles, open };
}

describe('ChatFiles.findOwned', () => {
    it('вызывает FindOwnedFilesUseCase с ownerId и возвращает активные файлы', async () => {
        const { adapter, findOwnedFiles } = setup({ a: view('a'), b: view('b') });
        const refs = await adapter.findOwned(OWNER, ['a', 'b']);
        expect(findOwnedFiles.execute).toHaveBeenCalledWith({ ownerId: OWNER, fileIds: ['a'] });
        expect(refs).toEqual([
            { fileId: 'a', name: 'a.pdf', mediaType: 'application/pdf', sizeBytes: 100, status: 'active' },
            { fileId: 'b', name: 'b.pdf', mediaType: 'application/pdf', sizeBytes: 100, status: 'active' },
        ]);
    });

    it('чужие и несуществующие файлы не попадают в ответ', async () => {
        const { adapter } = setup({ a: view('a'), x: 'foreign' });
        const refs = await adapter.findOwned(OWNER, ['x', 'a', 'missing']);
        expect(refs.map((r) => r.fileId)).toEqual(['a']);
    });

    it('удалённый по сроку файл возвращается со status expired', async () => {
        const { adapter } = setup({
            old: view('old', { status: 'deleted', deletedAt: new Date() }),
        });
        const refs = await adapter.findOwned(OWNER, ['old']);
        expect(refs).toEqual([
            {
                fileId: 'old',
                name: 'old.pdf',
                mediaType: 'application/pdf',
                sizeBytes: 100,
                status: 'expired',
            },
        ]);
    });
});

describe('ChatFiles.open', () => {
    it('пробрасывает результат OpenFileForProcessingUseCase', async () => {
        const payload = { stream: Readable.from(['x']), contentType: 'text/plain', sizeBytes: 1 };
        const { adapter, open } = setup({}, payload);
        await expect(adapter.open('a')).resolves.toBe(payload);
        expect(open.execute).toHaveBeenCalledWith('a');
    });

    it('null пробрасывается как есть', async () => {
        const { adapter } = setup({}, null);
        await expect(adapter.open('a')).resolves.toBeNull();
    });
});
