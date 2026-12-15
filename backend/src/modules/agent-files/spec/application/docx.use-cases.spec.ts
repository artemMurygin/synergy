import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    EditOperationError,
    VerificationRoundsExhaustedError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';
import { DocxUseCases } from '../../application/docx.use-cases';
import { buildDocx, type DocBlockInput } from '../support/docx-builder';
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
    /** Кладёт docx в рабочую папку запуска напрямую (создания docx в use case больше нет). */
    const put = async (name: string, blocks: readonly DocBlockInput[]): Promise<void> => {
        const data = await buildDocx(blocks);
        const fileName = WorkspaceFileName.of(name);
        factory.forRun(ctx).reserve(fileName, data.length);
        await storage.write(factory.workspaceIdOf(ctx), fileName, data);
    };
    return { storage, factory, docx, files, ctx, exhaust, put };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('DocxUseCases', () => {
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
        const { docx, ctx, put } = setup();
        await put(
            'big.docx',
            ['a', 'b', 'c'].map((c) => ({
                type: 'paragraph' as const,
                runs: [{ text: c.repeat(6000) }],
            })),
        );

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
        const createDoc = (
            put: (name: string, blocks: readonly DocBlockInput[]) => Promise<void>,
            name = 'report.docx',
        ): Promise<void> =>
            put(name, [
                { type: 'heading', level: 1, text: 'Отчёт' },
                { type: 'paragraph', runs: [{ text: 'Старый текст' }] },
            ]);

        it('применяет операции и записывает результат на место', async () => {
            const { docx, ctx, factory, put } = setup();
            await createDoc(put);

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
            const { docx, ctx, factory, storage, put } = setup();
            await createDoc(put);

            await docx.edit({
                ctx,
                name: 'report.docx',
                operations: [{ type: 'replace_text', find: 'Старый', replace: 'Новый' }],
            });

            const stored = storage.dirs.get(factory.workspaceIdOf(ctx))?.get('report.docx');
            expect(factory.forRun(ctx).totalBytes()).toBe(stored?.length);
        });

        it('неприменимая операция: ошибка с номером, файл не меняется', async () => {
            const { docx, ctx, storage, factory, put } = setup();
            await createDoc(put);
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

        it('после исчерпания кругов проверки правка запрещена', async () => {
            const { docx, ctx, exhaust, put } = setup();
            await createDoc(put);
            exhaust('report.docx');

            const editError = await docx
                .edit({
                    ctx,
                    name: 'report.docx',
                    operations: [{ type: 'delete_paragraph', paragraph: 2 }],
                })
                .catch((e: unknown) => e);

            expect(editError).toBeInstanceOf(VerificationRoundsExhaustedError);
        });
    });
});
