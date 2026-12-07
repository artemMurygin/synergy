import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { RecalcRegistries } from '../../application/recalc-registries';
import { RecalcXlsxUseCase } from '../../application/recalc-xlsx.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { ConversionFailedError, ExecutionBusyError, WorkspaceErrorCode } from '../../domain/errors';
import { ExecutionSlots } from '../../domain/execution-slots';
import { RecalcReport } from '../../domain/recalc-report';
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
    const registries = new RecalcRegistries();
    const useCase = new RecalcXlsxUseCase(factory, storage, engine, slots, registries, 0);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const put = async (name: string, content: string): Promise<void> => {
        const file = WorkspaceFileName.of(name);
        const data = Buffer.from(content);
        factory.forRun(ctx).reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    return { storage, factory, engine, slots, registries, useCase, ctx, put };
}

const report = (errors: Record<string, string[]> = {}): RecalcReport =>
    RecalcReport.of({ totalFormulas: 3, errors }, 50);

describe('RecalcXlsxUseCase', () => {
    it('recalculates, resizes accounting and records the report by new content hash', async () => {
        const s = setup();
        await s.put('book.xlsx', 'old');
        s.engine.onRecalc = async (file) => {
            await s.storage.write(
                s.factory.workspaceIdOf(s.ctx),
                file,
                Buffer.from('recalculated!'),
            );
            return report({ '#REF!': ['A!B1'] });
        };

        const result = await s.useCase.execute(s.ctx, 'book.xlsx');

        expect(result.status).toBe('errors_found');
        const name = WorkspaceFileName.of('book.xlsx');
        expect(s.factory.forRun(s.ctx).sizeOf(name)).toBe('recalculated!'.length);
        const hash = createHash('sha256').update('recalculated!').digest('hex');
        expect(s.registries.forRun(s.ctx).lookup('book.xlsx', hash)).toBe(result);
        expect(s.registries.forRun(s.ctx).lookup('book.xlsx', 'other')).toBeNull();
    });

    it('rejects a non-xlsx file with "ожидался xlsx"', async () => {
        const s = setup();
        await s.put('doc.docx', 'x');

        await expect(s.useCase.execute(s.ctx, 'doc.docx')).rejects.toMatchObject({
            code: WorkspaceErrorCode.NotXlsx,
            message: expect.stringContaining('ожидался xlsx') as string,
        });
        expect(s.engine.recalcs).toHaveLength(0);
    });

    it('fails when the file is missing', async () => {
        const s = setup();

        await expect(s.useCase.execute(s.ctx, 'no.xlsx')).rejects.toMatchObject({
            code: WorkspaceErrorCode.NotFound,
        });
    });

    it('returns engine failure as an error distinct from errors_found and frees the slot', async () => {
        const s = setup(1);
        await s.put('book.xlsx', 'x');
        s.engine.onRecalc = () => {
            throw new ConversionFailedError('битый файл');
        };

        await expect(s.useCase.execute(s.ctx, 'book.xlsx')).rejects.toBeInstanceOf(
            ConversionFailedError,
        );
        s.engine.onRecalc = () => report();
        await expect(s.useCase.execute(s.ctx, 'book.xlsx')).resolves.toMatchObject({
            status: 'success',
        });
    });

    it('fails with a busy error when slots are taken', async () => {
        const s = setup(1);
        await s.put('book.xlsx', 'x');
        const release = await s.slots.acquire(0);

        await expect(s.useCase.execute(s.ctx, 'book.xlsx')).rejects.toBeInstanceOf(
            ExecutionBusyError,
        );
        release();
    });
});
