import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { PreviewFileUseCase } from '../../application/preview-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { ConversionFailedError, ExecutionBusyError, WorkspaceErrorCode } from '../../domain/errors';
import { ExecutionSlots } from '../../domain/execution-slots';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { FakeOfficeEngine } from '../support/fake-office-engine';
import { FakeVision } from '../support/fake-vision';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(options: { vision?: boolean; maxConcurrent?: number } = {}) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const engine = new FakeOfficeEngine();
    const vision = new FakeVision();
    const slots = new ExecutionSlots(options.maxConcurrent ?? 2);
    const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const useCase = new PreviewFileUseCase(
        factory,
        slots,
        engine,
        options.vision === false ? null : vision,
        3,
        0,
        logger as unknown as PinoLogger,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    factory.forRun(ctx).reserve(WorkspaceFileName.of('doc.docx'), 1);
    return { engine, vision, slots, useCase, ctx };
}

describe('PreviewFileUseCase', () => {
    it('renders pages 1..previewMaxPages by default and describes each PNG', async () => {
        const s = setup();
        s.engine.pageCount = 10;

        const report = await s.useCase.execute(s.ctx, 'doc.docx');

        expect(s.engine.renders).toEqual([{ file: 'doc.docx', from: 1, to: 3 }]);
        expect(report.pageCount).toBe(10);
        expect(report.visionAvailable).toBe(true);
        expect(report.pages.map((p) => p.page)).toEqual([1, 2, 3]);
        expect(report.pages[0]).toEqual({ page: 1, description: 'описание png-1', text: 'text 1' });
        expect(s.vision.calls).toHaveLength(3);
        expect(s.vision.calls[0]?.image.mediaType).toBe('image/png');
        expect(s.vision.calls[0]?.question).toEqual(expect.stringContaining('вёрстк'));
    });

    it('appends the agent question to the fixed layout question', async () => {
        const s = setup();

        await s.useCase.execute(s.ctx, 'doc.docx', [1], 'Есть ли итоговая строка?');

        const question = s.vision.calls[0]?.question ?? '';
        expect(question).toContain('вёрстк');
        expect(question).toContain('Есть ли итоговая строка?');
    });

    it('truncates an explicit page list to the limit with a note', async () => {
        const s = setup();
        s.engine.pageCount = 20;

        const report = await s.useCase.execute(s.ctx, 'doc.docx', [2, 4, 6, 8, 10]);

        expect(report.pages.map((p) => p.page)).toEqual([2, 4, 6]);
        expect(report.notes.join(' ')).toContain('3');
    });

    it('drops page numbers beyond pageCount with a note', async () => {
        const s = setup();
        s.engine.pageCount = 2;

        const report = await s.useCase.execute(s.ctx, 'doc.docx', [2, 7]);

        expect(report.pages.map((p) => p.page)).toEqual([2]);
        expect(report.notes.join(' ')).toContain('7');
    });

    it('returns page text and visionAvailable false without vision', async () => {
        const s = setup({ vision: false });

        const report = await s.useCase.execute(s.ctx, 'doc.docx', [1]);

        expect(report.visionAvailable).toBe(false);
        expect(report.pages).toEqual([{ page: 1, description: null, text: 'text 1' }]);
    });

    it('keeps other pages when vision fails on one, marking it with a note', async () => {
        const s = setup();
        s.vision.failOn.add('png-2');

        const report = await s.useCase.execute(s.ctx, 'doc.docx');

        expect(report.pages.map((p) => p.description)).toEqual([
            'описание png-1',
            null,
            'описание png-3',
        ]);
        expect(report.pages[1]?.text).toBe('text 2');
        expect(report.notes.join(' ')).toContain('2');
    });

    it('does not put images into the result', async () => {
        const s = setup();

        const report = await s.useCase.execute(s.ctx, 'doc.docx');

        expect(JSON.stringify(report)).not.toContain('"png"');
        expect(Object.keys(report.pages[0] ?? {}).sort()).toEqual(['description', 'page', 'text']);
    });

    it('fails when the file is missing, on busy slots, and on render failure', async () => {
        const s = setup({ maxConcurrent: 1 });
        await expect(s.useCase.execute(s.ctx, 'no.docx')).rejects.toMatchObject({
            code: WorkspaceErrorCode.NotFound,
        });
        s.engine.failRender = new ConversionFailedError('x');
        await expect(s.useCase.execute(s.ctx, 'doc.docx')).rejects.toBeInstanceOf(
            ConversionFailedError,
        );
        const release = await s.slots.acquire(0);
        await expect(s.useCase.execute(s.ctx, 'doc.docx')).rejects.toBeInstanceOf(
            ExecutionBusyError,
        );
        release();
    });
});
