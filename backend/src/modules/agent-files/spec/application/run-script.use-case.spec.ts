import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { RunScriptUseCase } from '../../application/run-script.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceError } from '../../domain/errors';
import { ScriptExecutionLimits } from '../../domain/script-execution-limits';
import { ScriptRequest } from '../../domain/script-request';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { RenderSemaphore } from '../../infrastructure/libreoffice/render-semaphore';
import { FakeScriptRunner, FakeWorkspaceInspector } from '../support/script-doubles';

const limits = ScriptExecutionLimits.of({
    timeoutSec: 60,
    timeoutMaxSec: 180,
    memoryMb: 512,
    outputMaxChars: 100,
    maxConcurrent: 1,
    queueWaitSec: 1,
});
const request = (code = 'console.log(1)'): ScriptRequest => ScriptRequest.of({ code }, limits);

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(
    options: {
        maxFiles?: number;
        maxBytes?: number;
        queueWaitSec?: number;
        slots?: number;
    } = {},
) {
    const factory = new WorkspaceFactory(
        new InMemoryWorkspaceStorage(),
        WorkspaceLimits.of({ maxFiles: options.maxFiles ?? 5, maxBytes: options.maxBytes ?? 100 }),
    );
    const ledgers = new VerificationLedgers(1);
    const runner = new FakeScriptRunner();
    const inspector = new FakeWorkspaceInspector();
    const semaphore = new RenderSemaphore(options.slots ?? 1);
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const useCase = new RunScriptUseCase(
        factory,
        ledgers,
        semaphore,
        inspector,
        runner,
        options.queueWaitSec === undefined
            ? limits
            : ScriptExecutionLimits.of({
                  timeoutSec: 60,
                  timeoutMaxSec: 180,
                  memoryMb: 512,
                  outputMaxChars: 100,
                  maxConcurrent: 1,
                  queueWaitSec: options.queueWaitSec,
              }),
        (id) => `/w/${id}`,
        logger as unknown as PinoLogger,
        10,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { factory, ledgers, runner, inspector, semaphore, logger, useCase, ctx };
}

describe('RunScriptUseCase', () => {
    it('runs code from a service .cjs, reports created and removes the service file', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, output: 'done' };
        s.runner.onRun = () => {
            s.inspector.put('out.csv', 'abcd');
        };

        const result = await s.useCase.execute(s.ctx, request('console.log(1)'));

        expect(result.changes.created).toEqual(['out.csv']);
        expect(result.output).toBe('done');
        expect(s.runner.calls[0].scriptPath).toMatch(/\/w\/[^/]+\/\.script-.+\.cjs$/);
        expect([...s.inspector.scripts.values()]).toEqual(['console.log(1)']);
        expect([...s.inspector.files.keys()]).toEqual(['out.csv']);
        expect(s.factory.forRun(s.ctx).sizeOf(WorkspaceFileName.of('out.csv'))).toBe(4);
        expect(s.inspector.disposed).toHaveLength(1);
        expect(JSON.stringify(s.logger.info.mock.calls)).not.toContain('console.log');
    });

    it('runs a script file from the folder directly', async () => {
        const s = setup();
        const workspace = s.factory.forRun(s.ctx);
        workspace.reserve(WorkspaceFileName.of('gen.cjs'), 3);
        s.inspector.put('gen.cjs', 'abc');

        await s.useCase.execute(s.ctx, ScriptRequest.of({ fileName: 'gen.cjs' }, limits));

        expect(s.runner.calls[0]?.scriptPath).toMatch(/\/gen\.cjs$/);
        expect(s.inspector.scripts.size).toBe(0);
    });

    it('fails when the script file is missing', async () => {
        const s = setup();
        await expect(
            s.useCase.execute(s.ctx, ScriptRequest.of({ fileName: 'no.cjs' }, limits)),
        ).rejects.toBeInstanceOf(WorkspaceError);
        expect(s.runner.calls).toHaveLength(0);
    });

    it('fails with a busy error when no slot frees up in queueWaitSec', async () => {
        const s = setup({ queueWaitSec: 1 });
        const release = await s.semaphore.acquire(Date.now());
        vi.useFakeTimers();
        try {
            const pending = s.useCase.execute(s.ctx, request()).catch((e: unknown) => e);
            await vi.advanceTimersByTimeAsync(1500);
            const error = await pending;
            expect(error).toBeInstanceOf(WorkspaceError);
            expect((error as Error).message).toContain('слоты');
            expect((error as Error).message).toContain('повторите позже');
        } finally {
            vi.useRealTimers();
            release();
        }
        expect(s.runner.calls).toHaveLength(0);
    });

    it('releases the slot, removes service files and disposes backups when the runner throws', async () => {
        const s = setup();
        s.runner.failWith = new Error('spawn failed');

        await expect(s.useCase.execute(s.ctx, request())).rejects.toThrow('spawn failed');

        expect(s.inspector.files.size).toBe(0);
        expect(s.inspector.disposed).toHaveLength(1);
        s.runner.failWith = null;
        await expect(s.useCase.execute(s.ctx, request())).resolves.toBeDefined();
    });

    it('returns a non-zero exit code as a result', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, exitCode: 1, output: 'Error: x' };
        const result = await s.useCase.execute(s.ctx, request());
        expect(result.exitCode).toBe(1);
        expect(result.output).toBe('Error: x');
    });

    it('removes rejected entries and reports them', async () => {
        const s = setup();
        s.runner.onRun = () => {
            s.inspector.put('link', '', 'symlink');
            s.inspector.put('sub', '', 'dir');
            s.inspector.put('ok.txt', 'ab');
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.changes.rejected.map((r) => r.name).sort()).toEqual(['link', 'sub']);
        expect(result.changes.created).toEqual(['ok.txt']);
        expect([...s.inspector.files.keys()]).toEqual(['ok.txt']);
    });

    it('registers modified and deleted files and forgets deleted in the ledger', async () => {
        const s = setup();
        const workspace = s.factory.forRun(s.ctx);
        workspace.reserve(WorkspaceFileName.of('a.xlsx'), 3);
        workspace.reserve(WorkspaceFileName.of('b.xlsx'), 3);
        s.inspector.put('a.xlsx', 'aaa');
        s.inspector.put('b.xlsx', 'bbb');
        const forget = vi.spyOn(s.ledgers.for(s.ctx), 'forget');
        s.runner.onRun = () => {
            s.inspector.put('a.xlsx', 'aaaaaa');
            s.inspector.files.delete('b.xlsx');
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.changes.modified).toEqual(['a.xlsx']);
        expect(result.changes.deleted).toEqual(['b.xlsx']);
        expect(workspace.sizeOf(WorkspaceFileName.of('a.xlsx'))).toBe(6);
        expect(workspace.has(WorkspaceFileName.of('b.xlsx'))).toBe(false);
        expect(forget).toHaveBeenCalledWith('b.xlsx');
    });

    it('rolls back created and modified files when the folder limit is exceeded', async () => {
        const s = setup({ maxBytes: 20 });
        const workspace = s.factory.forRun(s.ctx);
        workspace.reserve(WorkspaceFileName.of('old.txt'), 5);
        s.inspector.put('old.txt', '12345');
        s.runner.onRun = () => {
            s.inspector.put('old.txt', '1'.repeat(15));
            s.inspector.put('big.bin', '2'.repeat(15));
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.rolledBack).toBe(true);
        expect(result.output).toContain('превышен лимит рабочей папки');
        expect(result.toText()).toContain('rolledBack');
        expect(s.inspector.files.has('big.bin')).toBe(false);
        expect(s.inspector.files.get('old.txt')?.content).toBe('12345');
        expect(workspace.sizeOf(WorkspaceFileName.of('old.txt'))).toBe(5);
        expect(workspace.has(WorkspaceFileName.of('big.bin'))).toBe(false);
    });

    it('rolls back when the file count limit is exceeded', async () => {
        const s = setup({ maxFiles: 1 });
        s.runner.onRun = () => {
            s.inspector.put('a.txt', 'a');
            s.inspector.put('b.txt', 'b');
        };
        const result = await s.useCase.execute(s.ctx, request());
        expect(result.rolledBack).toBe(true);
        expect(s.inspector.files.size).toBe(0);
    });

    it('restores a modified file whose verification rounds are exhausted', async () => {
        const s = setup();
        const workspace = s.factory.forRun(s.ctx);
        workspace.reserve(WorkspaceFileName.of('doc.docx'), 3);
        s.inspector.put('doc.docx', 'old');
        s.ledgers.for(s.ctx).recordCheck({
            fileName: 'doc.docx',
            hash: ContentHash.of(Buffer.from('old')),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
        s.runner.onRun = () => {
            s.inspector.put('doc.docx', 'newer');
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(s.inspector.files.get('doc.docx')?.content).toBe('old');
        expect(result.changes.modified).toEqual([]);
        expect(result.output).toContain('Лимит кругов проверки');
        expect(workspace.sizeOf(WorkspaceFileName.of('doc.docx'))).toBe(3);
    });

    it('serializes runs in the same workspace even when slots are free', async () => {
        const s = setup({ slots: 2 });
        let release: () => void = () => undefined;
        s.runner.gate = () =>
            new Promise<void>((resolve) => {
                release = resolve;
            });
        s.runner.onRun = (input) => {
            s.inspector.put(
                input.scriptPath.includes('.script-')
                    ? `f${String(s.runner.calls.length)}.txt`
                    : 'x',
                'ab',
            );
        };

        const a = s.useCase.execute(s.ctx, request('a'));
        const b = s.useCase.execute(s.ctx, request('b'));
        await vi.waitFor(() => {
            expect(s.runner.calls).toHaveLength(1);
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(s.runner.calls).toHaveLength(1);
        s.runner.gate = null;
        release();
        const [ra, rb] = await Promise.all([a, b]);

        expect(ra.changes.created).toEqual(['f1.txt']);
        expect(rb.changes.created).toEqual(['f2.txt']);
    });

    it('does not attribute files reserved by another tool during the run to the script', async () => {
        const s = setup();
        s.runner.onRun = () => {
            s.factory.forRun(s.ctx).reserve(WorkspaceFileName.of('notes.md'), 2);
            s.inspector.put('notes.md', 'hi');
            s.inspector.put('report.xlsx', 'abcd');
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.changes.created).toEqual(['report.xlsx']);
        expect(s.inspector.files.has('notes.md')).toBe(true);
        expect(s.factory.forRun(s.ctx).has(WorkspaceFileName.of('report.xlsx'))).toBe(true);
    });

    it('ignores storage temp files written during the run', async () => {
        const s = setup();
        s.runner.onRun = () => {
            s.inspector.put('.tmp-6f1d2c8e-0000-4000-8000-000000000000', 'zz');
            s.inspector.put('a.txt', 'ab');
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.changes.rejected).toEqual([]);
        expect(s.inspector.files.has('.tmp-6f1d2c8e-0000-4000-8000-000000000000')).toBe(true);
    });

    it('aborts the script and rolls back when disk usage exceeds the folder limit during the run', async () => {
        const s = setup({ maxBytes: 100 });
        s.runner.hangUntilAborted = true;
        s.runner.onRun = () => {
            s.inspector.put('big.bin', 'x'.repeat(10));
            s.inspector.usage = 5000;
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.rolledBack).toBe(true);
        expect(result.output).toContain('превышен лимит рабочей папки');
        expect(s.inspector.files.has('big.bin')).toBe(false);
    });
});
