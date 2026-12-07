import { describe, expect, it } from 'vitest';
import { type SnapshotEntry, WorkspaceSnapshot } from '../../domain/workspace-snapshot';

const file = (name: string, size = 1, mtimeMs = 1): SnapshotEntry => ({
    name,
    size,
    mtimeMs,
    kind: 'file',
});
const snap = (...entries: SnapshotEntry[]): WorkspaceSnapshot => WorkspaceSnapshot.of(entries);

describe('WorkspaceSnapshot.diff', () => {
    it('reports created, modified by size, modified by mtime and removed', () => {
        const before = snap(
            file('keep.txt'),
            file('size.txt', 1),
            file('time.txt', 1, 1),
            file('gone.txt'),
        );
        const after = snap(
            file('keep.txt'),
            file('size.txt', 2),
            file('time.txt', 1, 5),
            file('new.txt'),
        );

        expect(before.diff(after)).toEqual({
            created: ['new.txt'],
            modified: ['size.txt', 'time.txt'],
            removed: ['gone.txt'],
            rejected: [],
        });
    });

    it('rejects symlinks, dirs and invalid names without listing them as created', () => {
        const after = snap(
            { name: 'link', size: 0, mtimeMs: 1, kind: 'symlink' },
            { name: 'sub', size: 0, mtimeMs: 1, kind: 'dir' },
            { name: 'bad\u0001', size: 1, mtimeMs: 1, kind: 'invalid-name' },
            file('.hidden'),
            file('ok.txt'),
        );

        const changes = snap().diff(after);

        expect(changes.created).toEqual(['ok.txt']);
        expect(changes.rejected).toEqual([
            { name: 'link', kind: 'symlink' },
            { name: 'sub', kind: 'dir' },
            { name: 'bad\u0001', kind: 'invalid-name' },
            { name: '.hidden', kind: 'invalid-name' },
        ]);
    });

    it('treats a file replaced by a symlink as removed and rejected', () => {
        const changes = snap(file('a.txt')).diff(
            snap({ name: 'a.txt', size: 0, mtimeMs: 2, kind: 'symlink' }),
        );

        expect(changes.removed).toEqual(['a.txt']);
        expect(changes.rejected).toEqual([{ name: 'a.txt', kind: 'symlink' }]);
    });
});
