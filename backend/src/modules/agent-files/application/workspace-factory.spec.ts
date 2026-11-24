import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { WorkspaceLimits } from '../domain/workspace-limits';
import { InMemoryWorkspaceStorage } from './test-doubles';
import { WorkspaceFactory } from './workspace-factory';

const ctx = (threadId = 't1'): AgentRunContext =>
    AgentRunContext.create({ userId: 'u1', threadId });
const limits = WorkspaceLimits.of({ maxFiles: 2, maxBytes: 100 });
const name = (raw: string): WorkspaceFileName => WorkspaceFileName.of(raw);

describe('WorkspaceFactory', () => {
    it('returns the same workspace for repeated calls within a run', () => {
        const factory = new WorkspaceFactory(new InMemoryWorkspaceStorage(), limits);
        const run = ctx();

        expect(factory.forRun(run)).toBe(factory.forRun(run));
        expect(factory.workspaceIdOf(run)).toBe(factory.workspaceIdOf(run));
    });

    it('applies the configured limits', () => {
        const factory = new WorkspaceFactory(new InMemoryWorkspaceStorage(), limits);

        expect(factory.forRun(ctx()).limits).toBe(limits);
    });

    it('gives every run its own workspace and id', () => {
        const factory = new WorkspaceFactory(new InMemoryWorkspaceStorage(), limits);
        const a = ctx('a');
        const b = ctx('b');

        factory.forRun(a).reserve(name('same.txt'), 1);
        factory.forRun(b).reserve(name('same.txt'), 1);

        expect(factory.forRun(a)).not.toBe(factory.forRun(b));
        expect(factory.workspaceIdOf(a)).not.toBe(factory.workspaceIdOf(b));
        expect(factory.forRun(a).list()).toHaveLength(1);
    });

    it('is lazy: nothing is registered until forRun is called', async () => {
        const storage = new InMemoryWorkspaceStorage();
        const factory = new WorkspaceFactory(storage, limits);
        const run = ctx();

        await run.finish();

        expect(storage.dirs.size).toBe(0);
        expect(() => {
            factory.workspaceIdOf(run);
        }).toThrow(WorkspaceError);
    });

    it('destroys the folder and closes the workspace on ctx.finish', async () => {
        const storage = new InMemoryWorkspaceStorage();
        const factory = new WorkspaceFactory(storage, limits);
        const run = ctx();
        const workspace = factory.forRun(run);
        const id = factory.workspaceIdOf(run);
        await storage.write(id, name('a.txt'), Buffer.from('x'));

        await run.finish();

        expect(storage.dirs.has(id)).toBe(false);
        expect(workspace.isClosed()).toBe(true);
    });

    it('registers cleanup only once per run and does not touch other runs', async () => {
        const storage = new InMemoryWorkspaceStorage();
        const factory = new WorkspaceFactory(storage, limits);
        const a = ctx('a');
        const b = ctx('b');
        factory.forRun(a);
        factory.forRun(a);
        factory.forRun(b);
        const idB = factory.workspaceIdOf(b);
        await storage.write(idB, name('keep.txt'), Buffer.from('x'));

        await a.finish();

        expect(storage.dirs.get(idB)?.has('keep.txt')).toBe(true);
        expect(factory.forRun(b).isClosed()).toBe(false);
    });

    it('reports a closed workspace after the run finished', async () => {
        const factory = new WorkspaceFactory(new InMemoryWorkspaceStorage(), limits);
        const run = ctx();
        const workspace = factory.forRun(run);
        await run.finish();

        const error = catchError(() => {
            workspace.reserve(name('a.txt'), 1);
        });

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.Closed);
    });
});

function catchError(fn: () => void): unknown {
    try {
        fn();
    } catch (error) {
        return error;
    }
    return undefined;
}
