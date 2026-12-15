import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { PresentationUseCases } from '../../application/presentation.use-cases';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import type { EditOutcome } from '../../domain/edit-outcome';
import {
    EditOperationError,
    VerificationRoundsExhaustedError,
    type WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import { PresentationPort } from '../../domain/ports/presentation.port';
import type { PptxEditOperation } from '../../domain/presentation/pptx-edit-operation';
import type { PresentationText } from '../../domain/presentation/presentation-text';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';

class FakePresentation extends PresentationPort {
    reads: { file: Buffer; fromSlide: number; maxChars: number }[] = [];
    edits: { file: Buffer; operations: readonly PptxEditOperation[] }[] = [];
    failEditWith: Error | null = null;

    read(input: { file: Buffer; fromSlide: number; maxChars: number }): Promise<PresentationText> {
        this.reads.push(input);
        return Promise.resolve({ totalSlides: 3, slides: [], skippedImages: 0 });
    }

    edit(input: {
        file: Buffer;
        operations: readonly PptxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }> {
        this.edits.push(input);
        if (this.failEditWith !== null) return Promise.reject(this.failEditWith);
        return Promise.resolve({
            file: Buffer.from('PPTX-EDITED-LONGER'),
            outcome: { applied: input.operations.length, replacements: 0, warnings: [] },
        });
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1_000_000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const presentation = new FakePresentation();
    const ledgers = new VerificationLedgers(1);
    const useCases = new PresentationUseCases(factory, storage, presentation, ledgers, {
        readMaxChars: 5000,
    });
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });

    const put = async (name: string, content: Buffer | string): Promise<void> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        const workspace = factory.forRun(ctx);
        if (workspace.has(file)) workspace.release(file);
        workspace.reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    const stored = (name: string): Buffer | undefined =>
        storage.dirs.get(factory.workspaceIdOf(ctx))?.get(name);
    const exhaust = (fileName: string): void => {
        ledgers.for(ctx).recordCheck({
            fileName,
            hash: ContentHash.of(Buffer.from('x')),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    return { useCases, presentation, ctx, factory, storage, put, stored, exhaust };
}

const errorOf = async (promise: Promise<unknown>): Promise<unknown> =>
    promise.catch((e: unknown) => e);

describe('PresentationUseCases', () => {
    describe('read', () => {
        it('читает слайды с первого и с лимитом объёма из настроек', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            const result = await useCases.read(ctx, { name: 'deck.pptx' });

            expect(result.totalSlides).toBe(3);
            expect(presentation.reads[0]).toMatchObject({ fromSlide: 1, maxChars: 5000 });
            expect(presentation.reads[0]?.file.toString()).toBe('PPTX');
        });

        it('передаёт fromSlide', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            await useCases.read(ctx, { name: 'deck.pptx', fromSlide: 4 });

            expect(presentation.reads[0]?.fromSlide).toBe(4);
        });

        it('нет файла — NOT_FOUND, не pptx — NOT_PPTX', async () => {
            const { useCases, ctx, put } = setup();
            await put('a.docx', 'x');

            const missing = await errorOf(useCases.read(ctx, { name: 'nope.pptx' }));
            const wrong = await errorOf(useCases.read(ctx, { name: 'a.docx' }));

            expect((missing as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
            expect((wrong as WorkspaceError).code).toBe(WorkspaceErrorCode.NotPptx);
        });
    });

    describe('edit', () => {
        const operations = [{ type: 'delete_slide' as const, slide: 2 }];

        it('применяет правку и записывает результат на место с учётом размера', async () => {
            const { useCases, presentation, ctx, put, stored, factory } = setup();
            await put('deck.pptx', 'PPTX');

            const outcome = await useCases.edit(ctx, { name: 'deck.pptx', operations });

            expect(outcome).toEqual({ applied: 1, replacements: 0, warnings: [] });
            expect(presentation.edits[0]?.file.toString()).toBe('PPTX');
            expect(stored('deck.pptx')?.toString()).toBe('PPTX-EDITED-LONGER');
            expect(factory.forRun(ctx).totalBytes()).toBe(18);
            expect(factory.forRun(ctx).list()).toHaveLength(1);
        });

        it('ошибка операции: файл не меняется', async () => {
            const { useCases, presentation, ctx, put, stored } = setup();
            await put('deck.pptx', 'PPTX');
            presentation.failEditWith = new EditOperationError(1, 'слайда 2 нет');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations }));

            expect(error).toBeInstanceOf(EditOperationError);
            expect(stored('deck.pptx')?.toString()).toBe('PPTX');
        });

        it('невалидная пачка отклоняется до обращения к файлу', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations: [] }));

            expect(error).toBeInstanceOf(EditOperationError);
            expect(presentation.edits).toHaveLength(0);
        });

        it('нет файла — NOT_FOUND, не pptx — NOT_PPTX', async () => {
            const { useCases, ctx, put } = setup();
            await put('a.docx', 'x');

            const missing = await errorOf(useCases.edit(ctx, { name: 'nope.pptx', operations }));
            const wrong = await errorOf(useCases.edit(ctx, { name: 'a.docx', operations }));

            expect((missing as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
            expect((wrong as WorkspaceError).code).toBe(WorkspaceErrorCode.NotPptx);
        });

        it('после исчерпания кругов проверки правка запрещена', async () => {
            const { useCases, presentation, ctx, put, exhaust } = setup();
            await put('deck.pptx', 'PPTX');
            exhaust('deck.pptx');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations }));

            expect(error).toBeInstanceOf(VerificationRoundsExhaustedError);
            expect(presentation.edits).toHaveLength(0);
        });
    });
});
