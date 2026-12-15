import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode, WorkspaceLimitError } from '../domain/errors';
import { WorkspaceLimits } from '../domain/workspace-limits';
import { DocxWordDocument } from '../infrastructure/docx-word-document';
import { DocxUseCases } from './docx.use-cases';
import { InMemoryWorkspaceStorage } from './test-doubles';
import { WorkspaceFactory } from './workspace-factory';
import { WorkspaceFilesUseCases } from './workspace-files.use-cases';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 2, maxBytes: 1_000_000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const docx = new DocxUseCases(factory, storage, new DocxWordDocument());
    const files = new WorkspaceFilesUseCases(factory, storage);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { storage, factory, docx, files, ctx };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('DocxUseCases', () => {
    it('creates a docx in the workspace and reads it back', async () => {
        const { docx, ctx, factory } = setup();

        const entry = await docx.create({
            ctx,
            name: 'report.docx',
            blocks: [
                { type: 'heading', level: 1, text: 'Отчёт' },
                { type: 'table', header: ['A'], rows: [['1']] },
            ],
        });

        expect(entry.name).toBe('report.docx');
        expect(entry.sizeBytes).toBeGreaterThan(0);
        expect(factory.forRun(ctx).totalBytes()).toBe(entry.sizeBytes);
        const read = await docx.read({ ctx, name: 'report.docx' });
        expect(read.blocks).toEqual([
            { type: 'heading', level: 1, text: 'Отчёт', paragraph: 1, editable: true },
            { type: 'table', table: 1, editable: true, header: ['A'], rows: [['1']] },
        ]);
    });

    it('rejects an invalid block as INVALID_SPEC and writes nothing', async () => {
        const { docx, ctx, files } = setup();

        const code = await codeOf(
            docx.create({
                ctx,
                name: 'a.docx',
                blocks: [{ type: 'heading', level: 4, text: 'x' }],
            }),
        );

        expect(code).toBe(WorkspaceErrorCode.InvalidSpec);
        expect(await files.list({ ctx })).toEqual([]);
    });

    it('rejects empty block list and a name without .docx', async () => {
        const { docx, ctx } = setup();

        expect(await codeOf(docx.create({ ctx, name: 'a.docx', blocks: [] }))).toBe(
            WorkspaceErrorCode.InvalidSpec,
        );
        expect(
            await codeOf(
                docx.create({
                    ctx,
                    name: 'a.txt',
                    blocks: [{ type: 'heading', level: 1, text: 'x' }],
                }),
            ),
        ).toBe(WorkspaceErrorCode.InvalidSpec);
    });

    it('overwrites an existing docx and keeps the accounting right', async () => {
        const { docx, ctx, factory } = setup();
        const blocks = (text: string): { type: 'heading'; level: 1; text: string }[] => [
            { type: 'heading', level: 1, text },
        ];
        await docx.create({ ctx, name: 'a.docx', blocks: blocks('one') });

        const entry = await docx.create({ ctx, name: 'a.docx', blocks: blocks('two') });

        expect(factory.forRun(ctx).list()).toHaveLength(1);
        expect(factory.forRun(ctx).totalBytes()).toBe(entry.sizeBytes);
    });

    it('enforces the file count limit and leaves no partial file', async () => {
        const { docx, ctx, files } = setup(
            WorkspaceLimits.of({ maxFiles: 1, maxBytes: 1_000_000 }),
        );
        const blocks = [{ type: 'heading' as const, level: 1, text: 'x' }];
        await docx.create({ ctx, name: 'a.docx', blocks });

        const error = await docx.create({ ctx, name: 'b.docx', blocks }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect((await files.list({ ctx })).map((f) => f.name)).toEqual(['a.docx']);
    });

    it('enforces the total size limit', async () => {
        const { docx, ctx } = setup(WorkspaceLimits.of({ maxFiles: 5, maxBytes: 100 }));

        const code = await codeOf(
            docx.create({
                ctx,
                name: 'a.docx',
                blocks: [{ type: 'heading', level: 1, text: 'x' }],
            }),
        );

        expect(code).toBe(WorkspaceErrorCode.TotalSizeLimit);
    });

    it('read: missing file is NOT_FOUND', async () => {
        const { docx, ctx } = setup();

        expect(await codeOf(docx.read({ ctx, name: 'nope.docx' }))).toBe(
            WorkspaceErrorCode.NotFound,
        );
    });

    it('read: corrupted file gives CORRUPTED', async () => {
        const { docx, files, ctx } = setup();
        await files.writeText({ ctx, name: 'bad.docx', content: 'not a docx' });

        expect(await codeOf(docx.read({ ctx, name: 'bad.docx' }))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
    });

    it('read: paginates by offset and validates it', async () => {
        const { docx, ctx } = setup();
        await docx.create({
            ctx,
            name: 'big.docx',
            blocks: ['a', 'b', 'c'].map((c) => ({
                type: 'paragraph' as const,
                runs: [{ text: c.repeat(6000) }],
            })),
        });

        const first = await docx.read({ ctx, name: 'big.docx' });
        expect(first.blocks).toHaveLength(1);
        expect(first.nextOffset).toBe(1);
        const second = await docx.read({ ctx, name: 'big.docx', offset: 1 });
        expect(second.blocks).toHaveLength(1);
        expect(await codeOf(docx.read({ ctx, name: 'big.docx', offset: -1 }))).toBe(
            WorkspaceErrorCode.InvalidSpec,
        );
    });
});
