import { describe, expect, it } from 'vitest';
import { type SnapshotEntry, WorkspaceSnapshot } from '../../domain/workspace-snapshot';

const file = (name: string, hash: string, sizeBytes = 1): SnapshotEntry => ({
    name,
    kind: 'file',
    sizeBytes,
    hash,
});

describe('WorkspaceSnapshot.diff', () => {
    it('находит созданные, изменённые по хэшу и удалённые файлы', () => {
        const before = WorkspaceSnapshot.of([
            file('a.xlsx', 'h1'),
            file('b.docx', 'h2'),
            file('c.txt', 'h3'),
        ]);
        const after = WorkspaceSnapshot.of([
            file('a.xlsx', 'h1x'),
            file('c.txt', 'h3'),
            file('d.pptx', 'h4'),
        ]);
        expect(before.diff(after)).toEqual({
            created: ['d.pptx'],
            modified: ['a.xlsx'],
            deleted: ['b.docx'],
            rejected: [],
        });
    });

    it('не считает изменением тот же хэш при другом размере', () => {
        const before = WorkspaceSnapshot.of([file('a.txt', 'h', 1)]);
        const after = WorkspaceSnapshot.of([file('a.txt', 'h', 2)]);
        expect(before.diff(after).modified).toEqual([]);
    });

    it('относит каталоги, ссылки и недопустимые имена к rejected', () => {
        const before = WorkspaceSnapshot.of([]);
        const after = WorkspaceSnapshot.of([
            { name: 'sub', kind: 'dir', sizeBytes: 0, hash: '' },
            { name: 'link', kind: 'symlink', sizeBytes: 0, hash: '' },
            { name: 'bad\u0001', kind: 'invalid-name', sizeBytes: 0, hash: '' },
            file('.hidden', 'h'),
            file('ok.txt', 'h'),
        ]);
        const changes = before.diff(after);
        expect(changes.created).toEqual(['ok.txt']);
        expect(changes.rejected).toEqual([
            { name: 'sub', kind: 'dir' },
            { name: 'link', kind: 'symlink' },
            { name: 'bad\u0001', kind: 'invalid-name' },
            { name: '.hidden', kind: 'invalid-name' },
        ]);
    });

    it('файл, заменённый ссылкой, считается удалённым и отклонённым', () => {
        const before = WorkspaceSnapshot.of([file('a.txt', 'h')]);
        const after = WorkspaceSnapshot.of([
            { name: 'a.txt', kind: 'symlink', sizeBytes: 0, hash: '' },
        ]);
        expect(before.diff(after)).toEqual({
            created: [],
            modified: [],
            deleted: ['a.txt'],
            rejected: [{ name: 'a.txt', kind: 'symlink' }],
        });
    });
});
