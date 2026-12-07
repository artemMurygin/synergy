import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { RunScriptUseCase } from '../../application/run-script.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import {
    ExecutionBusyError,
    ScriptTimeoutError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../../domain/errors';
import { ExecutionSlots } from '../../domain/execution-slots';
import { SandboxLimits } from '../../domain/sandbox-limits';
import { ScriptRequest } from '../../domain/script-request';
import type { SnapshotEntry } from '../../domain/workspace-snapshot';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { FakeScriptRunner } from '../support/fake-script-runner';
import { FakeWorkspaceInspector } from '../support/fake-workspace-inspector';

const request = (code = 'print(1)'): ScriptRequest =>
    ScriptRequest.of({ language: 'python', code }, { defaultTimeoutSec: 60, maxTimeoutSec: 180 });

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(maxConcurrent = 2) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const runner = new FakeScriptRunner();
    const inspector = new FakeWorkspaceInspector();
    const slots = new ExecutionSlots(maxConcurrent);
    const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const useCase = new RunScriptUseCase(
        factory,
        slots,
        inspector,
        runner,
        SandboxLimits.of(
            { timeoutSec: 60, memoryMb: 768, cpuSec: 120, maxFileBytes: 1000, outputMaxChars: 100 },
            1000,
        ),
        'soft',
        0,
        logger as unknown as PinoLogger,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const entry = (name: string, size: number, mtimeMs = 1): SnapshotEntry => ({
        name,
        size,
        mtimeMs,
        kind: 'file',
    });
    return { factory, runner, inspector, slots, logger, useCase, ctx, entry };
}

describe('RunScriptUseCase', () => {
    it('registers a created file and reports it in changes', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, stdoutStderr: 'done' };
        s.runner.onRun = () => {
            s.inspector.entries = [s.entry('out.csv', 40)];
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.exitCode).toBe(0);
        expect(result.output).toBe('done');
        expect(result.changes.created).toEqual(['out.csv']);
        const workspace = s.factory.forRun(s.ctx);
        expect(workspace.sizeOf(WorkspaceFileName.of('out.csv'))).toBe(40);
        expect(s.runner.calls[0]?.execDir).toContain(s.factory.workspaceIdOf(s.ctx));
        expect(s.inspector.clearedExec).toHaveLength(1);
    });

    it('returns a non-zero exit code as a result, not an error', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, exitCode: 1, stdoutStderr: 'Traceback' };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.exitCode).toBe(1);
        expect(result.output).toBe('Traceback');
        expect(result.timedOut).toBe(false);
    });

    it('throws ScriptTimeoutError with the limit on timeout and still clears exec dir', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, exitCode: null, timedOut: true, durationMs: 60000 };

        const error = await s.useCase.execute(s.ctx, request()).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ScriptTimeoutError);
        expect((error as ScriptTimeoutError).message).toContain('превышено время выполнения');
        expect(s.inspector.clearedExec).toHaveLength(1);
    });

    it('rolls back created and modified files when the folder limit is exceeded', async () => {
        const s = setup();
        const workspace = s.factory.forRun(s.ctx);
        workspace.reserve(WorkspaceFileName.of('old.txt'), 100);
        s.inspector.entries = [s.entry('old.txt', 100)];
        s.runner.onRun = () => {
            s.inspector.entries = [s.entry('old.txt', 600), s.entry('big.bin', 900)];
        };

        const error = await s.useCase.execute(s.ctx, request()).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect((error as WorkspaceLimitError).code).toBe(WorkspaceErrorCode.TotalSizeLimit);
        expect(s.inspector.removed.flat().sort()).toEqual(['big.bin', 'old.txt']);
        expect(s.inspector.clearedExec).toHaveLength(1);
    });

    it('removes symlinks and marks them as rejected', async () => {
        const s = setup();
        s.runner.onRun = () => {
            s.inspector.entries = [
                s.entry('ok.txt', 10),
                { name: 'link', size: 0, mtimeMs: 1, kind: 'symlink' },
            ];
        };

        const result = await s.useCase.execute(s.ctx, request());

        expect(result.changes.rejected).toEqual([{ name: 'link', kind: 'symlink' }]);
        expect(result.changes.created).toEqual(['ok.txt']);
        expect(s.inspector.removed.flat()).toEqual(['link']);
    });

    it('fails with a busy error when slots are taken and releases nothing extra', async () => {
        const s = setup(1);
        const release = await s.slots.acquire(0);

        await expect(s.useCase.execute(s.ctx, request())).rejects.toBeInstanceOf(
            ExecutionBusyError,
        );
        expect(s.runner.calls).toHaveLength(0);
        release();
        await expect(s.useCase.execute(s.ctx, request())).resolves.toBeDefined();
    });

    it('clears the exec dir and releases the slot when the runner throws', async () => {
        const s = setup(1);
        s.runner.failWith = new Error('spawn failed');

        await expect(s.useCase.execute(s.ctx, request())).rejects.toThrow('spawn failed');

        expect(s.inspector.clearedExec).toHaveLength(1);
        s.runner.failWith = null;
        await expect(s.useCase.execute(s.ctx, request())).resolves.toBeDefined();
    });

    it('logs language, duration, code and output size but not script or output', async () => {
        const s = setup();
        s.runner.output = { ...s.runner.output, stdoutStderr: 'SECRET-OUTPUT' };

        await s.useCase.execute(s.ctx, request('print("SECRET-CODE")'));

        const logged = JSON.stringify(s.logger.info.mock.calls);
        expect(logged).toContain('python');
        expect(logged).toContain('durationMs');
        expect(logged).toContain('exitCode');
        expect(logged).toContain('outputChars');
        expect(logged).not.toContain('SECRET');
    });

    it('fails when the script file is not in the workspace', async () => {
        const s = setup();
        const byFile = ScriptRequest.of(
            { language: 'python', file: 'missing.py' },
            { defaultTimeoutSec: 60, maxTimeoutSec: 180 },
        );

        await expect(s.useCase.execute(s.ctx, byFile)).rejects.toMatchObject({
            code: WorkspaceErrorCode.NotFound,
        });
        expect(s.runner.calls).toHaveLength(0);
    });
});
