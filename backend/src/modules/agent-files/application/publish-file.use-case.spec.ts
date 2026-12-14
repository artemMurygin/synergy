import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../domain/ports/user-files.port';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { WorkspaceLimits } from '../domain/workspace-limits';
import { PublishedFileRegistries } from './published-file-registry';
import { PublishFileUseCase } from './publish-file.use-case';
import { InMemoryWorkspaceStorage } from './test-doubles';
import { WorkspaceFactory } from './workspace-factory';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

class FakeUserFiles extends UserFilesPort {
    saved: SaveDocumentInput[] = [];

    findOwned(): Promise<FindOwnedFileResult> {
        return Promise.resolve({ status: 'not_found' });
    }

    open(): Promise<Buffer | null> {
        return Promise.resolve(null);
    }

    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        return Promise.resolve({
            id: `saved-${String(this.saved.length)}`,
            name: input.name,
            mediaType: input.mediaType,
            kind: 'document',
            sizeBytes: input.buffer.length,
        });
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const userFiles = new FakeUserFiles();
    const useCase = new PublishFileUseCase(
        factory,
        storage,
        userFiles,
        new PublishedFileRegistries(),
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });

    const put = async (name: string, content: Buffer | string): Promise<void> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        const workspace = factory.forRun(ctx);
        if (workspace.has(file)) workspace.release(file);
        workspace.reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    return { storage, userFiles, useCase, ctx, put };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('PublishFileUseCase', () => {
    it('публикует .pptx с MIME презентации', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('deck.pptx', 'pptx-bytes');

        await useCase.execute({ ctx, name: 'deck.pptx' });

        expect(userFiles.saved[0]?.mediaType).toBe(
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        );
    });

    it('сохраняет файл как документ пользователя и добавляет вложение в ctx', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('result.xlsx', 'xlsx-bytes');

        const ref = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(userFiles.saved).toHaveLength(1);
        expect(userFiles.saved[0]).toMatchObject({
            ownerId: 'u1',
            name: 'result.xlsx',
            mediaType: XLSX,
        });
        expect(userFiles.saved[0]?.buffer.toString()).toBe('xlsx-bytes');
        expect(ref).toMatchObject({ fileId: 'saved-1', name: 'result.xlsx', kind: 'document' });
        expect(ctx.attachments.list().map((a) => a.fileId)).toEqual(['saved-1']);
    });

    it('отклоняет пустой файл, ничего не прикладывая', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('empty.xlsx', '');

        expect(await codeOf(useCase.execute({ ctx, name: 'empty.xlsx' }))).toBe(
            WorkspaceErrorCode.InvalidSpec,
        );
        expect(userFiles.saved).toHaveLength(0);
        expect(ctx.attachments.list()).toEqual([]);
    });

    it('отклоняет неподдерживаемый тип с перечнем допустимых', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('run.exe', 'MZ');

        const error = await useCase.execute({ ctx, name: 'run.exe' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.UnsupportedKind);
        expect((error as WorkspaceError).message).toContain('xlsx');
        expect((error as WorkspaceError).message).toContain('docx');
        expect(userFiles.saved).toHaveLength(0);
        expect(ctx.attachments.list()).toEqual([]);
    });

    it('не публикует изображения', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('pic.png', 'png');

        expect(await codeOf(useCase.execute({ ctx, name: 'pic.png' }))).toBe(
            WorkspaceErrorCode.UnsupportedKind,
        );
        expect(userFiles.saved).toHaveLength(0);
    });

    it('отсутствующий файл папки даёт «не найден»', async () => {
        const { useCase, ctx } = setup();
        expect(await codeOf(useCase.execute({ ctx, name: 'nope.xlsx' }))).toBe(
            WorkspaceErrorCode.NotFound,
        );
    });

    it('повторная публикация того же файла возвращает прежний fileId без дубликата', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('result.xlsx', 'same');

        const first = await useCase.execute({ ctx, name: 'result.xlsx' });
        const second = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(second.fileId).toBe(first.fileId);
        expect(userFiles.saved).toHaveLength(1);
        expect(ctx.attachments.list()).toHaveLength(1);
    });

    it('изменённое содержимое даёт новый файл', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('result.xlsx', 'v1');
        const first = await useCase.execute({ ctx, name: 'result.xlsx' });
        await put('result.xlsx', 'v2');
        const second = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(second.fileId).not.toBe(first.fileId);
        expect(userFiles.saved).toHaveLength(2);
        expect(ctx.attachments.list()).toHaveLength(2);
    });
});
