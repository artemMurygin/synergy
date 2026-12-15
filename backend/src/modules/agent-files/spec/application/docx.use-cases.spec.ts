import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    EditOperationError,
    VerificationRoundsExhaustedError,
    WorkspaceError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../../domain/errors';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';
import { DocxUseCases } from '../../application/docx.use-cases';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceFilesUseCases } from '../../application/workspace-files.use-cases';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 2, maxBytes: 1_000_000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const ledgers = new VerificationLedgers(1);
    const docx = new DocxUseCases(factory, storage, new DocxWordDocument(), ledgers);
    const files = new WorkspaceFilesUseCases(factory, storage, ledgers);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    /** Один круг проверки исчерпывает лимит: правка файла после него запрещена. */
    const exhaust = (fileName: string): void => {
        ledgers.for(ctx).recordCheck({
            fileName,
            hash: ContentHash.of(Buffer.from('x')),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    return { storage, factory, docx, files, ctx, exhaust };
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

    describe('edit', () => {
        const createDoc = async (
            docx: DocxUseCases,
            ctx: AgentRunContext,
            name = 'report.docx',
        ): Promise<void> => {
            await docx.create({
                ctx,
                name,
                blocks: [
                    { type: 'heading', level: 1, text: 'Отчёт' },
                    { type: 'paragraph', runs: [{ text: 'Старый текст' }] },
                ],
            });
        };

        it('применяет операции и записывает результат на место', async () => {
            const { docx, ctx, factory } = setup();
            await createDoc(docx, ctx);

            const outcome = await docx.edit({
                ctx,
                name: 'report.docx',
                operations: [{ type: 'set_paragraph_text', paragraph: 2, text: 'Новый текст' }],
            });

            expect(outcome).toMatchObject({ applied: 1, replacements: 0, warnings: [] });
            const read = await docx.read({ ctx, name: 'report.docx' });
            expect(JSON.stringify(read.blocks)).toContain('Новый текст');
            expect(JSON.stringify(read.blocks)).not.toContain('Старый текст');
            expect(factory.forRun(ctx).list()).toHaveLength(1);
        });

        it('учёт размера папки следует за новым размером файла', async () => {
            const { docx, ctx, factory, storage } = setup();
            await createDoc(docx, ctx);

            await docx.edit({
                ctx,
                name: 'report.docx',
                operations: [{ type: 'replace_text', find: 'Старый', replace: 'Новый' }],
            });

            const stored = storage.dirs.get(factory.workspaceIdOf(ctx))?.get('report.docx');
            expect(factory.forRun(ctx).totalBytes()).toBe(stored?.length);
        });

        it('неприменимая операция: ошибка с номером, файл не меняется', async () => {
            const { docx, ctx, storage, factory } = setup();
            await createDoc(docx, ctx);
            const before = Buffer.from(
                storage.dirs.get(factory.workspaceIdOf(ctx))?.get('report.docx') ?? '',
            );

            const error = await docx
                .edit({
                    ctx,
                    name: 'report.docx',
                    operations: [
                        { type: 'set_paragraph_text', paragraph: 2, text: 'ok' },
                        { type: 'delete_paragraph', paragraph: 99 },
                    ],
                })
                .catch((e: unknown) => e);

            expect(error).toBeInstanceOf(EditOperationError);
            expect((error as Error).message).toContain('2');
            expect(storage.dirs.get(factory.workspaceIdOf(ctx))?.get('report.docx')).toEqual(
                before,
            );
        });

        it('отсутствующий файл: NOT_FOUND', async () => {
            const { docx, ctx } = setup();

            expect(
                await codeOf(
                    docx.edit({
                        ctx,
                        name: 'nope.docx',
                        operations: [{ type: 'delete_paragraph', paragraph: 1 }],
                    }),
                ),
            ).toBe(WorkspaceErrorCode.NotFound);
        });

        it('после исчерпания кругов проверки правка и пересоздание запрещены', async () => {
            const { docx, ctx, exhaust } = setup();
            await createDoc(docx, ctx);
            exhaust('report.docx');

            const editError = await docx
                .edit({
                    ctx,
                    name: 'report.docx',
                    operations: [{ type: 'delete_paragraph', paragraph: 2 }],
                })
                .catch((e: unknown) => e);
            const createError = await createDoc(docx, ctx).catch((e: unknown) => e);

            expect(editError).toBeInstanceOf(VerificationRoundsExhaustedError);
            expect(createError).toBeInstanceOf(VerificationRoundsExhaustedError);
        });
    });
});
