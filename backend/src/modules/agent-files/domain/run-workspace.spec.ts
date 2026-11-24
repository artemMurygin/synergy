import { describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode, WorkspaceLimitError } from './errors';
import { RunWorkspace } from './run-workspace';
import { WorkspaceFileName } from './workspace-file-name';
import { WorkspaceLimits } from './workspace-limits';

const name = (raw: string): WorkspaceFileName => WorkspaceFileName.of(raw);
const workspace = (maxFiles = 3, maxBytes = 100): RunWorkspace =>
    new RunWorkspace(WorkspaceLimits.of({ maxFiles, maxBytes }));

describe('WorkspaceLimits', () => {
    it('accepts positive integers', () => {
        const limits = WorkspaceLimits.of({ maxFiles: 20, maxBytes: 1000 });

        expect(limits.maxFiles).toBe(20);
        expect(limits.maxBytes).toBe(1000);
    });

    it('converts megabytes', () => {
        expect(WorkspaceLimits.fromMegabytes({ maxFiles: 1, maxMegabytes: 2 }).maxBytes).toBe(
            2 * 1024 * 1024,
        );
    });

    it.each([
        [0, 10],
        [-1, 10],
        [1.5, 10],
        [1, 0],
        [1, Number.NaN],
    ])('rejects maxFiles=%s maxBytes=%s', (maxFiles, maxBytes) => {
        expect(() => WorkspaceLimits.of({ maxFiles, maxBytes })).toThrow(WorkspaceError);
    });
});

describe('RunWorkspace.reserve', () => {
    it('registers files and reports usage', () => {
        const ws = workspace();

        ws.reserve(name('a.txt'), 10);
        ws.reserve(name('b.txt'), 20);

        expect(ws.list()).toEqual([
            { name: 'a.txt', sizeBytes: 10 },
            { name: 'b.txt', sizeBytes: 20 },
        ]);
        expect(ws.totalBytes()).toBe(30);
    });

    it('rejects the file over the count limit and mentions the limit', () => {
        const ws = workspace(2);
        ws.reserve(name('a'), 1);
        ws.reserve(name('b'), 1);

        const error = catchError(() => {
            ws.reserve(name('c'), 1);
        });

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect((error as WorkspaceLimitError).code).toBe(WorkspaceErrorCode.FileCountLimit);
        expect((error as WorkspaceLimitError).limit).toBe(2);
        expect((error as Error).message).toContain('2');
        expect(ws.list()).toHaveLength(2);
    });

    it('rejects the file over the total size limit and leaves state unchanged', () => {
        const ws = workspace(5, 100);
        ws.reserve(name('a'), 60);

        const error = catchError(() => {
            ws.reserve(name('b'), 41);
        });

        expect(error).toBeInstanceOf(WorkspaceLimitError);
        expect((error as WorkspaceLimitError).code).toBe(WorkspaceErrorCode.TotalSizeLimit);
        expect(ws.totalBytes()).toBe(60);
        expect(ws.list()).toHaveLength(1);
    });

    it('allows exactly the limit', () => {
        const ws = workspace(1, 100);

        ws.reserve(name('a'), 100);

        expect(ws.totalBytes()).toBe(100);
    });

    it('rejects a duplicate name', () => {
        const ws = workspace();
        ws.reserve(name('a.txt'), 1);

        const error = catchError(() => {
            ws.reserve(name('a.txt'), 1);
        });

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NameTaken);
    });

    it('rejects a negative size', () => {
        expect(() => {
            workspace().reserve(name('a'), -1);
        }).toThrow(WorkspaceError);
    });

    it('proposes a free name with a suffix', () => {
        const ws = workspace();
        ws.reserve(name('a.xlsx'), 1);
        ws.reserve(name('a (2).xlsx'), 1);

        expect(ws.freeName(name('a.xlsx')).value).toBe('a (3).xlsx');
        expect(ws.freeName(name('b.xlsx')).value).toBe('b.xlsx');
    });

    it('forbids writing after close', () => {
        const ws = workspace();
        ws.close();

        const error = catchError(() => {
            ws.reserve(name('a'), 1);
        });

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.Closed);
        expect(ws.isClosed()).toBe(true);
    });
});

describe('RunWorkspace resize, release, rename', () => {
    it('resize checks the total size against the limit', () => {
        const ws = workspace(5, 100);
        ws.reserve(name('a'), 50);
        ws.reserve(name('b'), 40);

        expect(() => {
            ws.resize(name('a'), 61);
        }).toThrow(WorkspaceLimitError);
        ws.resize(name('a'), 60);

        expect(ws.totalBytes()).toBe(100);
    });

    it('resize of an unknown file is NotFound', () => {
        const error = catchError(() => {
            workspace().resize(name('x'), 1);
        });

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
    });

    it('release frees the slot and size', () => {
        const ws = workspace(1, 100);
        ws.reserve(name('a'), 10);

        ws.release(name('a'));
        ws.reserve(name('b'), 10);

        expect(ws.list()).toEqual([{ name: 'b', sizeBytes: 10 }]);
    });

    it('rename keeps size and refuses a taken name', () => {
        const ws = workspace();
        ws.reserve(name('a'), 5);
        ws.reserve(name('b'), 7);

        const error = catchError(() => {
            ws.rename(name('a'), name('b'));
        });
        ws.rename(name('a'), name('c'));

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NameTaken);
        expect(ws.has(name('a'))).toBe(false);
        expect(ws.sizeOf(name('c'))).toBe(5);
    });

    it('mutations are forbidden after close', () => {
        const ws = workspace();
        ws.reserve(name('a'), 1);
        ws.close();

        expect(() => {
            ws.resize(name('a'), 2);
        }).toThrow(WorkspaceError);
        expect(() => {
            ws.release(name('a'));
        }).toThrow(WorkspaceError);
        expect(() => {
            ws.rename(name('a'), name('b'));
        }).toThrow(WorkspaceError);
    });
});

function catchError(fn: () => void): unknown {
    try {
        fn();
    } catch (e) {
        return e;
    }
    return undefined;
}
