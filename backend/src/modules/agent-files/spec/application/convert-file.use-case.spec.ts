import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ConvertFileUseCase } from '../../application/convert-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { ExecutionBusyError, WorkspaceErrorCode, WorkspaceLimitError } from '../../domain/errors';
import { ExecutionSlots } from '../../domain/execution-slots';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { FakeOfficeEngine } from '../support/fake-office-engine';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(maxConcurrent = 2) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const engine = new FakeOfficeEngine();
    const slots = new ExecutionSlots(maxConcurrent);
    const useCase = new ConvertFileUseCase(factory, storage, engine, slots, 0);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const put = async (name: string, content: string): Promise<void> => {
        const file = WorkspaceFileName.of(name);
        const data = Buffer.from(content);
        factory.forRun(ctx).reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    engine.onConvert = async (outName) => {
        await storage.write(factory.workspaceIdOf(ctx), outName, Buffer.alloc(engine.outSize));
    };
    return { storage, factory, engine, slots, useCase, ctx, put };
}

describe('ConvertFileUseCase', () => {
    it('converts into <base>.<ext>, registers its size and leaves the source untouched', async () => {
        const s = setup();
        await s.put('report.xlsx', 'source');
        s.engine.outSize = 50;

        const result = await s.useCase.execute(s.ctx, 'report.xlsx', 'pdf');

        expect(result).toEqual({ name: 'report.pdf', sizeBytes: 50 });
        const workspace = s.factory.forRun(s.ctx);
        expect(workspace.sizeOf(WorkspaceFileName.of('report.pdf'))).toBe(50);
        expect(workspace.sizeOf(WorkspaceFileName.of('report.xlsx'))).toBe(6);
        expect(s.engine.converts[0]?.target.target).toBe('pdf');
    });

    it('picks a free name when the result name is taken', async () => {
        const s = setup();
        await s.put('a.doc', 'src');
        await s.put('a.docx', 'taken');

        const result = await s.useCase.execute(s.ctx, 'a.doc', 'docx');

        expect(result.name).toBe('a (2).docx');
        expect(s.engine.converts[0]?.outName).toBe('a (2).docx');
    });

    it('rejects an unsupported pair before taking a slot', async () => {
        const s = setup();
        await s.put('a.xlsx', 'x');

        await expect(s.useCase.execute(s.ctx, 'a.xlsx', 'docx')).rejects.toMatchObject({
            code: WorkspaceErrorCode.InvalidSpec,
        });
        expect(s.engine.converts).toHaveLength(0);
    });

    it('removes the result and fails with the limit when the folder limit is exceeded', async () => {
        const s = setup();
        await s.put('a.xlsx', 'x');
        s.engine.outSize = 2000;

        const error = await s.useCase.execute(s.ctx, 'a.xlsx', 'pdf').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect(s.factory.forRun(s.ctx).has(WorkspaceFileName.of('a.pdf'))).toBe(false);
        expect(s.storage.dirs.get(s.factory.workspaceIdOf(s.ctx))?.has('a.pdf')).toBe(false);
    });

    it('fails when the source is missing or slots are busy', async () => {
        const s = setup(1);
        await expect(s.useCase.execute(s.ctx, 'no.doc', 'pdf')).rejects.toMatchObject({
            code: WorkspaceErrorCode.NotFound,
        });
        await s.put('a.doc', 'x');
        const release = await s.slots.acquire(0);
        await expect(s.useCase.execute(s.ctx, 'a.doc', 'pdf')).rejects.toBeInstanceOf(
            ExecutionBusyError,
        );
        release();
    });
});
