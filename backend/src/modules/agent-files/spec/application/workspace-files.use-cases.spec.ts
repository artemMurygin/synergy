import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    VerificationRoundsExhaustedError,
    WorkspaceError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../../domain/errors';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceFilesUseCases } from '../../application/workspace-files.use-cases';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 3, maxBytes: 100 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const ledgers = new VerificationLedgers(1);
    const files = new WorkspaceFilesUseCases(factory, storage, ledgers);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    /** Записывает проверку файла: при лимите 1 круг правка файла после неё запрещена. */
    const check = (fileName: string, content: string): void => {
        ledgers.for(ctx).recordCheck({
            fileName,
            hash: ContentHash.of(Buffer.from(content)),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    return { storage, factory, files, ctx, ledgers, check };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('WorkspaceFilesUseCases', () => {
    describe('list', () => {
        it('returns an empty list for a fresh workspace', async () => {
            const { files, ctx } = setup();

            expect(await files.list({ ctx })).toEqual([]);
        });

        it('returns names, sizes and kinds', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'abc' });
            await files.writeText({ ctx, name: 'Data.CSV', content: 'x' });
            await files.writeText({ ctx, name: 'noext', content: 'xy' });

            expect(await files.list({ ctx })).toEqual([
                { name: 'a.txt', sizeBytes: 3, kind: 'txt' },
                { name: 'Data.CSV', sizeBytes: 1, kind: 'csv' },
                { name: 'noext', sizeBytes: 2, kind: 'file' },
            ]);
        });
    });

    describe('writeText / readText', () => {
        it('writes and reads back, counting bytes not characters', async () => {
            const { files, ctx, factory } = setup();

            const entry = await files.writeText({ ctx, name: 'a.txt', content: 'привет' });

            expect(entry).toEqual({ name: 'a.txt', sizeBytes: 12 });
            expect(factory.forRun(ctx).totalBytes()).toBe(12);
            expect(await files.readText({ ctx, name: 'a.txt' })).toEqual({ text: 'привет' });
        });

        it('overwrites an existing file and updates the size', async () => {
            const { files, ctx, factory } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'long text' });

            await files.writeText({ ctx, name: 'a.txt', content: 'x' });

            expect(factory.forRun(ctx).totalBytes()).toBe(1);
            expect(await files.readText({ ctx, name: 'a.txt' })).toEqual({ text: 'x' });
        });

        it('rejects a name with a path as outside the workspace', async () => {
            const { files, ctx } = setup();

            expect(
                await codeOf(files.writeText({ ctx, name: '../../evil.txt', content: 'x' })),
            ).toBe(WorkspaceErrorCode.PathOutside);
            expect(await files.list({ ctx })).toEqual([]);
        });

        it('does not read another file through a path', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'passwd', content: 'secret' });

            expect(await codeOf(files.readText({ ctx, name: '../../etc/passwd' }))).toBe(
                WorkspaceErrorCode.PathOutside,
            );
        });

        it('rejects a write over the size limit and leaves no partial file', async () => {
            const { files, ctx, storage, factory } = setup(
                WorkspaceLimits.of({ maxFiles: 3, maxBytes: 5 }),
            );

            const error = await files
                .writeText({ ctx, name: 'a.txt', content: 'too long' })
                .catch((e: unknown) => e);

            expect(error).toBeInstanceOf(WorkspaceLimitError);
            expect(storage.dirs.get(factory.workspaceIdOf(ctx))?.size ?? 0).toBe(0);
            expect(factory.forRun(ctx).list()).toEqual([]);
        });

        it('rejects an overwrite over the limit and keeps the old content', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 3, maxBytes: 5 }));
            await files.writeText({ ctx, name: 'a.txt', content: 'abc' });

            await expect(
                files.writeText({ ctx, name: 'a.txt', content: 'abcdefgh' }),
            ).rejects.toBeInstanceOf(WorkspaceLimitError);

            expect(await files.readText({ ctx, name: 'a.txt' })).toEqual({ text: 'abc' });
        });

        it('rejects the file count limit', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 1, maxBytes: 100 }));
            await files.writeText({ ctx, name: 'a.txt', content: 'x' });

            expect(await codeOf(files.writeText({ ctx, name: 'b.txt', content: 'x' }))).toBe(
                WorkspaceErrorCode.FileCountLimit,
            );
        });

        it('rolls back the accounting when the storage write fails', async () => {
            const { files, ctx, storage, factory } = setup();
            storage.failNextWrite = true;

            await expect(files.writeText({ ctx, name: 'a.txt', content: 'x' })).rejects.toThrow(
                'disk failure',
            );

            expect(factory.forRun(ctx).list()).toEqual([]);
        });

        it('restores the previous size when an overwrite fails', async () => {
            const { files, ctx, storage, factory } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'abc' });
            storage.failNextWrite = true;

            await expect(
                files.writeText({ ctx, name: 'a.txt', content: 'abcdef' }),
            ).rejects.toThrow();

            expect(factory.forRun(ctx).totalBytes()).toBe(3);
        });

        it('reports a missing file on read', async () => {
            const { files, ctx } = setup();

            expect(await codeOf(files.readText({ ctx, name: 'nope.txt' }))).toBe(
                WorkspaceErrorCode.NotFound,
            );
        });

        it('rejects binary files', async () => {
            const { files, ctx, storage, factory } = setup();
            await files.writeText({ ctx, name: 'a.bin', content: 'x' });
            storage.dirs
                .get(factory.workspaceIdOf(ctx))
                ?.set('a.bin', Buffer.from([0x50, 0x4b, 0, 3]));

            expect(await codeOf(files.readText({ ctx, name: 'a.bin' }))).toBe(
                WorkspaceErrorCode.BinaryFile,
            );
        });
    });

    describe('readText chunking', () => {
        it('returns the first part with nextOffset when the file is larger than the length', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1000 }));
            await files.writeText({ ctx, name: 'big.txt', content: '0123456789' });

            expect(await files.readText({ ctx, name: 'big.txt', length: 4 })).toEqual({
                text: '0123',
                nextOffset: 4,
            });
        });

        it('reads by offset and length until the end', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1000 }));
            await files.writeText({ ctx, name: 'big.txt', content: '0123456789' });

            expect(await files.readText({ ctx, name: 'big.txt', offset: 4, length: 4 })).toEqual({
                text: '4567',
                nextOffset: 8,
            });
            expect(await files.readText({ ctx, name: 'big.txt', offset: 8, length: 4 })).toEqual({
                text: '89',
            });
        });

        it('caps the answer at the maximum chunk length', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1_000_000 }));
            await files.writeText({ ctx, name: 'big.txt', content: 'a'.repeat(50_000) });

            const chunk = await files.readText({ ctx, name: 'big.txt', length: 40_000 });

            expect(chunk.text).toHaveLength(20_000);
            expect(chunk.nextOffset).toBe(20_000);
        });

        it('uses a default length bounded below the whole big file', async () => {
            const { files, ctx } = setup(WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1_000_000 }));
            await files.writeText({ ctx, name: 'big.txt', content: 'a'.repeat(50_000) });

            const chunk = await files.readText({ ctx, name: 'big.txt' });

            expect(chunk.text.length).toBeLessThan(50_000);
            expect(chunk.nextOffset).toBe(chunk.text.length);
        });

        it('rejects an invalid offset', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'x' });

            expect(await codeOf(files.readText({ ctx, name: 'a.txt', offset: -1 }))).toBe(
                WorkspaceErrorCode.InvalidSpec,
            );
        });
    });

    describe('delete', () => {
        it('removes the file from the storage and the accounting', async () => {
            const { files, ctx, factory } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'abc' });

            await files.delete({ ctx, name: 'a.txt' });

            expect(await files.list({ ctx })).toEqual([]);
            expect(factory.forRun(ctx).totalBytes()).toBe(0);
        });

        it('reports a missing file', async () => {
            const { files, ctx } = setup();

            expect(await codeOf(files.delete({ ctx, name: 'a.txt' }))).toBe(
                WorkspaceErrorCode.NotFound,
            );
        });
    });

    describe('rename', () => {
        it('renames in the storage and the accounting', async () => {
            const { files, ctx, storage, factory } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'abc' });

            const entry = await files.rename({ ctx, name: 'a.txt', newName: 'b.txt' });

            expect(entry).toEqual({ name: 'b.txt', sizeBytes: 3 });
            expect(await files.readText({ ctx, name: 'b.txt' })).toEqual({ text: 'abc' });
            expect(storage.dirs.get(factory.workspaceIdOf(ctx))?.has('a.txt')).toBe(false);
        });

        it('rejects a taken target name and keeps the source', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'a' });
            await files.writeText({ ctx, name: 'b.txt', content: 'b' });

            expect(await codeOf(files.rename({ ctx, name: 'a.txt', newName: 'b.txt' }))).toBe(
                WorkspaceErrorCode.NameTaken,
            );
            expect(await files.readText({ ctx, name: 'a.txt' })).toEqual({ text: 'a' });
        });

        it('reports a missing source and rejects a new name with a path', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'a.txt', content: 'a' });

            expect(await codeOf(files.rename({ ctx, name: 'zzz', newName: 'b.txt' }))).toBe(
                WorkspaceErrorCode.NotFound,
            );
            expect(await codeOf(files.rename({ ctx, name: 'a.txt', newName: '../c.txt' }))).toBe(
                WorkspaceErrorCode.PathOutside,
            );
        });
    });

    describe('журнал проверки', () => {
        const publishable = (
            ledgers: VerificationLedgers,
            ctx: AgentRunContext,
            fileName: string,
            content: string,
        ): unknown => {
            try {
                return ledgers
                    .for(ctx)
                    .assertPublishable({ fileName, hash: ContentHash.of(Buffer.from(content)) });
            } catch (error) {
                return error;
            }
        };

        it('rename переносит запись журнала на новое имя', async () => {
            const { files, ctx, ledgers, check } = setup();
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' });
            check('a.docx', 'abc');

            await files.rename({ ctx, name: 'a.docx', newName: 'b.docx' });

            expect(publishable(ledgers, ctx, 'b.docx', 'abc')).toBeInstanceOf(VerificationReport);
            expect(publishable(ledgers, ctx, 'a.docx', 'abc')).toBeInstanceOf(Error);
        });

        it('delete удаляет запись журнала', async () => {
            const { files, ctx, ledgers, check } = setup();
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' });
            check('a.docx', 'abc');

            await files.delete({ ctx, name: 'a.docx' });

            expect(publishable(ledgers, ctx, 'a.docx', 'abc')).toBeInstanceOf(Error);
        });

        it('rename не позволяет сменить тип офисного файла (обход шлюза проверки)', async () => {
            const { files, ctx } = setup();
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' });

            expect(await codeOf(files.rename({ ctx, name: 'a.docx', newName: 'a.doc' }))).toBe(
                WorkspaceErrorCode.InvalidSpec,
            );
            expect(await files.readText({ ctx, name: 'a.docx' })).toEqual({ text: 'abc' });
        });

        it('delete не обнуляет лимит кругов: пересозданный файл править нельзя', async () => {
            const { files, ctx, check } = setup();
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' });
            check('a.docx', 'abc');

            await files.delete({ ctx, name: 'a.docx' });
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' }).catch(() => undefined);

            const error = await files
                .writeText({ ctx, name: 'a.docx', content: 'new' })
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(VerificationRoundsExhaustedError);
        });

        it('write_text запрещён после исчерпания кругов проверки', async () => {
            const { files, ctx, check } = setup();
            await files.writeText({ ctx, name: 'a.docx', content: 'abc' });
            check('a.docx', 'abc');

            const error = await files
                .writeText({ ctx, name: 'a.docx', content: 'new' })
                .catch((e: unknown) => e);

            expect(error).toBeInstanceOf(VerificationRoundsExhaustedError);
            expect(await files.readText({ ctx, name: 'a.docx' })).toEqual({ text: 'abc' });
        });
    });

    it('isolates two runs', async () => {
        const { files, ctx } = setup();
        const other = AgentRunContext.create({ userId: 'u1', threadId: 't2' });
        await files.writeText({ ctx, name: 'a.txt', content: 'one' });
        await files.writeText({ ctx: other, name: 'a.txt', content: 'two' });

        expect(await files.readText({ ctx, name: 'a.txt' })).toEqual({ text: 'one' });
        expect(await files.readText({ ctx: other, name: 'a.txt' })).toEqual({ text: 'two' });
    });
});
