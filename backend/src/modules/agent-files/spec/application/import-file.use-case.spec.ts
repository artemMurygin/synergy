import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode, WorkspaceLimitError } from '../../domain/errors';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { ImportFileUseCase } from '../../application/import-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { ContentHash } from '../../domain/verification/content-hash';

class FakeUserFiles extends UserFilesPort {
    files = new Map<string, { result: FindOwnedFileResult; content: Buffer | null }>();
    opened: string[] = [];
    saved: SaveDocumentInput[] = [];

    add(ref: UserFileRef, content: Buffer | null = Buffer.from('data')): void {
        this.files.set(ref.id, { result: { status: 'found', file: ref }, content });
    }

    findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult> {
        if (ownerId !== 'u1') return Promise.resolve({ status: 'not_found' });
        return Promise.resolve(this.files.get(fileId)?.result ?? { status: 'not_found' });
    }

    open(fileId: string): Promise<Buffer | null> {
        this.opened.push(fileId);
        return Promise.resolve(this.files.get(fileId)?.content ?? null);
    }

    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        throw new Error('not used');
    }
}

const ref = (over: Partial<UserFileRef> = {}): UserFileRef => ({
    id: 'f1',
    name: 'report.xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'document',
    sizeBytes: 4,
    ...over,
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 2, maxBytes: 100 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const userFiles = new FakeUserFiles();
    const ledgers = new VerificationLedgers(3);
    const useCase = new ImportFileUseCase(factory, storage, userFiles, ledgers);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { storage, factory, userFiles, useCase, ctx, ledgers };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('ImportFileUseCase', () => {
    it('copies an attachment into the workspace', async () => {
        const { useCase, ctx, storage, factory, userFiles } = setup();
        userFiles.add(ref());

        const entry = await useCase.execute({ ctx, fileId: 'f1' });

        expect(entry).toEqual({ name: 'report.xlsx', sizeBytes: 4 });
        expect(storage.dirs.get(factory.workspaceIdOf(ctx))?.get('report.xlsx')?.toString()).toBe(
            'data',
        );
        expect(factory.forRun(ctx).list()).toEqual([{ name: 'report.xlsx', sizeBytes: 4 }]);
    });

    it('запоминает хэш импортированного вложения: оно публикуется без проверки', async () => {
        const { useCase, ctx, userFiles, ledgers } = setup();
        userFiles.add(ref());

        const entry = await useCase.execute({ ctx, fileId: 'f1' });

        const report = ledgers.for(ctx).assertPublishable({
            fileName: entry.name,
            hash: ContentHash.of(Buffer.from('data')),
        });
        expect(report).toBeNull();
        expect(() =>
            ledgers.for(ctx).assertPublishable({
                fileName: entry.name,
                hash: ContentHash.of(Buffer.from('changed')),
            }),
        ).toThrow();
    });

    it('при суффиксе имени журнал ведётся по итоговому имени', async () => {
        const { useCase, ctx, userFiles, ledgers } = setup();
        userFiles.add(ref());
        await useCase.execute({ ctx, fileId: 'f1' });

        const second = await useCase.execute({ ctx, fileId: 'f1' });

        expect(second.name).toBe('report (2).xlsx');
        expect(
            ledgers.for(ctx).assertPublishable({
                fileName: 'report (2).xlsx',
                hash: ContentHash.of(Buffer.from('data')),
            }),
        ).toBeNull();
    });

    it('sanitizes the name taken from the stored file', async () => {
        const { useCase, ctx, userFiles } = setup();
        userFiles.add(ref({ name: '../../etc/pass wd.xlsx' }));

        const entry = await useCase.execute({ ctx, fileId: 'f1' });

        expect(entry.name).toBe('pass wd.xlsx');
    });

    it('adds a suffix when the name is taken', async () => {
        const { useCase, ctx, userFiles } = setup();
        userFiles.add(ref());

        await useCase.execute({ ctx, fileId: 'f1' });
        const second = await useCase.execute({ ctx, fileId: 'f1' });

        expect(second.name).toBe('report (2).xlsx');
    });

    it('also imports images', async () => {
        const { useCase, ctx, userFiles } = setup();
        userFiles.add(ref({ name: 'p.png', mediaType: 'image/png', kind: 'image' }));

        expect((await useCase.execute({ ctx, fileId: 'f1' })).name).toBe('p.png');
    });

    it('rejects a recording and does not read it', async () => {
        const { useCase, ctx, userFiles, factory } = setup();
        userFiles.add(ref({ kind: 'recording', name: 'r.mp3' }));

        expect(await codeOf(useCase.execute({ ctx, fileId: 'f1' }))).toBe(
            WorkspaceErrorCode.UnsupportedKind,
        );
        expect(userFiles.opened).toEqual([]);
        expect(factory.forRun(ctx).list()).toEqual([]);
    });

    it('treats a foreign file like a missing one', async () => {
        const { useCase, ctx, userFiles, storage } = setup();
        userFiles.add(ref());
        const foreign = AgentRunContext.create({ userId: 'u2', threadId: 't2' });

        const error = await useCase
            .execute({ ctx: foreign, fileId: 'f1' })
            .catch((e: unknown) => e);
        const missing = await useCase.execute({ ctx, fileId: 'nope' }).catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
        expect((error as WorkspaceError).message).toBe('файл не найден');
        expect((missing as WorkspaceError).message).toBe((error as WorkspaceError).message);
        expect(storage.dirs.size).toBe(0);
    });

    it('reports an expired file', async () => {
        const { useCase, ctx, userFiles } = setup();
        userFiles.files.set('f1', { result: { status: 'expired' }, content: null });

        const error = await useCase.execute({ ctx, fileId: 'f1' }).catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.Expired);
        expect((error as WorkspaceError).message).toBe('срок хранения истёк');
    });

    it('reports not found and frees the reservation when the content is unavailable', async () => {
        const { useCase, ctx, userFiles, factory } = setup();
        userFiles.add(ref(), null);

        expect(await codeOf(useCase.execute({ ctx, fileId: 'f1' }))).toBe(
            WorkspaceErrorCode.NotFound,
        );
        expect(factory.forRun(ctx).list()).toEqual([]);
    });

    it('rejects a file over the size limit before reading it', async () => {
        const { useCase, ctx, userFiles, factory } = setup(
            WorkspaceLimits.of({ maxFiles: 2, maxBytes: 3 }),
        );
        userFiles.add(ref({ sizeBytes: 4 }));

        const error = await useCase.execute({ ctx, fileId: 'f1' }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect(userFiles.opened).toEqual([]);
        expect(factory.forRun(ctx).list()).toEqual([]);
    });

    it('releases the reservation when the write fails', async () => {
        const { useCase, ctx, userFiles, storage, factory } = setup();
        userFiles.add(ref());
        storage.failNextWrite = true;

        await expect(useCase.execute({ ctx, fileId: 'f1' })).rejects.toThrow('disk failure');

        expect(factory.forRun(ctx).list()).toEqual([]);
    });

    it('does not change the source file', async () => {
        const { useCase, ctx, userFiles } = setup();
        const original = Buffer.from('data');
        userFiles.add(ref(), original);

        await useCase.execute({ ctx, fileId: 'f1' });

        expect(original.toString()).toBe('data');
        expect(userFiles.saved).toEqual([]);
    });
});
