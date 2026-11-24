import { describe, expect, it } from 'vitest';
import { WorkspaceErrorCode, WorkspaceError } from './errors';
import { MAX_WORKSPACE_FILE_NAME_LENGTH, WorkspaceFileName } from './workspace-file-name';

describe('WorkspaceFileName.of', () => {
    it('keeps a plain name', () => {
        expect(WorkspaceFileName.of('report.xlsx').value).toBe('report.xlsx');
    });

    it.each([
        '../../etc/passwd',
        'dir/sub/file.txt',
        'C:\\Users\\x\\a.docx',
        '..\\a.txt',
        '/etc/cron.d/x',
        '..',
    ])('rejects the path %s as outside the workspace', (raw) => {
        let error: unknown;
        try {
            WorkspaceFileName.of(raw);
        } catch (e) {
            error = e;
        }

        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.PathOutside);
        expect((error as WorkspaceError).message).toBe('путь вне рабочей папки');
    });

    it('strips leading dots', () => {
        expect(WorkspaceFileName.of('.env').value).toBe('env');
        expect(WorkspaceFileName.of('..hidden.txt').value).toBe('hidden.txt');
    });

    it('removes control characters and null bytes', () => {
        expect(WorkspaceFileName.of('a\u0000b\u0007c\n.txt').value).toBe('abc.txt');
    });

    it('truncates to 120 characters keeping the extension', () => {
        const name = WorkspaceFileName.of(`${'a'.repeat(300)}.xlsx`).value;

        expect(name).toHaveLength(MAX_WORKSPACE_FILE_NAME_LENGTH);
        expect(name.endsWith('.xlsx')).toBe(true);
    });

    it.each(['', '   ', '.', '\u0000', '...'])('rejects empty result for %j', (raw) => {
        let error: unknown;
        try {
            WorkspaceFileName.of(raw);
        } catch (e) {
            error = e;
        }

        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.InvalidName);
    });

    it('compares by value', () => {
        expect(WorkspaceFileName.of('a.txt').equals(WorkspaceFileName.of('./a.txt'))).toBe(true);
    });
});

describe('WorkspaceFileName.withSuffix', () => {
    it('inserts the suffix before the extension', () => {
        expect(WorkspaceFileName.of('a.xlsx').withSuffix(2).value).toBe('a (2).xlsx');
    });

    it('appends the suffix to a name without extension', () => {
        expect(WorkspaceFileName.of('notes').withSuffix(3).value).toBe('notes (3)');
    });

    it('stays within the limit', () => {
        const name = WorkspaceFileName.of(`${'a'.repeat(200)}.xlsx`).withSuffix(12);

        expect(name.value.length).toBeLessThanOrEqual(MAX_WORKSPACE_FILE_NAME_LENGTH);
        expect(name.value.endsWith(' (12).xlsx')).toBe(true);
    });
});
