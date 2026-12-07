import { describe, expect, it } from 'vitest';
import { type WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { RunWorkspace } from '../../domain/run-workspace';
import { type SnapshotEntry, WorkspaceSnapshot } from '../../domain/workspace-snapshot';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';

const file = (name: string, size: number, mtimeMs = 1): SnapshotEntry => ({
    name,
    size,
    mtimeMs,
    kind: 'file',
});
const snap = (...entries: SnapshotEntry[]): WorkspaceSnapshot => WorkspaceSnapshot.of(entries);
const name = (raw: string): WorkspaceFileName => WorkspaceFileName.of(raw);

function workspace(maxFiles = 3, maxBytes = 100): RunWorkspace {
    const ws = new RunWorkspace(WorkspaceLimits.of({ maxFiles, maxBytes }));
    ws.reserve(name('a.txt'), 10);
    ws.reserve(name('b.txt'), 20);
    return ws;
}
const before = snap(file('a.txt', 10), file('b.txt', 20));

describe('RunWorkspace.reconcile', () => {
    it('updates accounting for created, modified and removed files', () => {
        const ws = workspace();

        const { changes, overLimit } = ws.reconcile(
            before,
            snap(file('a.txt', 15, 2), file('c.txt', 5)),
        );

        expect(overLimit).toBeNull();
        expect(changes.created).toEqual(['c.txt']);
        expect(changes.modified).toEqual(['a.txt']);
        expect(changes.removed).toEqual(['b.txt']);
        expect(ws.list()).toEqual([
            { name: 'a.txt', sizeBytes: 15 },
            { name: 'c.txt', sizeBytes: 5 },
        ]);
    });

    it('returns overLimit by size and leaves accounting unchanged', () => {
        const ws = workspace(5, 100);

        const { overLimit } = ws.reconcile(
            before,
            snap(file('a.txt', 10), file('b.txt', 20), file('big.bin', 90)),
        );

        expect(overLimit).toMatchObject({ code: WorkspaceErrorCode.TotalSizeLimit, limit: 100 });
        expect(ws.list()).toEqual([
            { name: 'a.txt', sizeBytes: 10 },
            { name: 'b.txt', sizeBytes: 20 },
        ]);
    });

    it('returns overLimit by file count and leaves accounting unchanged', () => {
        const ws = workspace(3, 1000);

        const { overLimit } = ws.reconcile(
            before,
            snap(file('a.txt', 10), file('b.txt', 20), file('c.txt', 1), file('d.txt', 1)),
        );

        expect(overLimit).toMatchObject({ code: WorkspaceErrorCode.FileCountLimit, limit: 3 });
        expect(ws.list()).toHaveLength(2);
    });

    it('does not count rejected entries', () => {
        const ws = workspace(3, 100);

        const { changes, overLimit } = ws.reconcile(
            before,
            snap(file('a.txt', 10), file('b.txt', 20), {
                name: 'l',
                size: 999,
                mtimeMs: 1,
                kind: 'symlink',
            }),
        );

        expect(overLimit).toBeNull();
        expect(changes.rejected).toHaveLength(1);
        expect(ws.totalBytes()).toBe(30);
    });

    it('throws the closed-workspace error after close', () => {
        const ws = workspace();
        ws.close();

        expect(() => ws.reconcile(before, before)).toThrow(
            expect.objectContaining({ code: WorkspaceErrorCode.Closed }) as WorkspaceError,
        );
    });
});
