import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceError } from '../../../domain/errors';
import { DiskWorkspaceInspector } from '../../../infrastructure/scripts/disk-workspace-inspector';

describe('DiskWorkspaceInspector', () => {
    let base: string;
    let dir: string;
    let outside: string;
    let inspector: DiskWorkspaceInspector;

    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'disk-insp-'));
        dir = join(base, 'run');
        outside = join(base, 'outside');
        await mkdir(dir);
        await mkdir(outside);
        inspector = new DiskWorkspaceInspector();
    });

    afterEach(async () => {
        await rm(base, { recursive: true, force: true });
    });

    const kinds = async (): Promise<Record<string, string>> =>
        Object.fromEntries(
            [...(await inspector.snapshot(dir)).entries.values()].map((e) => [e.name, e.kind]),
        );

    describe('snapshot', () => {
        it('различает файл, ссылку, каталог и недопустимое имя без перехода по ссылкам', async () => {
            await writeFile(join(dir, 'a.txt'), 'hello');
            await symlink('/etc/passwd', join(dir, 'link.txt'));
            await mkdir(join(dir, 'sub'));
            await writeFile(join(dir, '..hidden'), 'x');

            expect(await kinds()).toEqual({
                'a.txt': 'file',
                'link.txt': 'symlink',
                sub: 'dir',
                '..hidden': 'invalid-name',
            });
        });

        it('считает размер и SHA-256 файла; для не-файлов хэш пустой', async () => {
            await writeFile(join(dir, 'a.txt'), 'hello');
            await symlink(join(outside, 'nope'), join(dir, 'link.txt'));

            const { entries } = await inspector.snapshot(dir);

            expect(entries.get('a.txt')).toEqual({
                name: 'a.txt',
                kind: 'file',
                sizeBytes: 5,
                hash: createHash('sha256').update('hello').digest('hex'),
            });
            expect(entries.get('link.txt')?.hash).toBe('');
        });

        it('снимки до и после дают diff по хэшу', async () => {
            await writeFile(join(dir, 'keep.txt'), '1');
            await writeFile(join(dir, 'change.txt'), '1');
            await writeFile(join(dir, 'gone.txt'), '1');
            const before = await inspector.snapshot(dir);
            await writeFile(join(dir, 'change.txt'), '2');
            await rm(join(dir, 'gone.txt'));
            await writeFile(join(dir, 'new.txt'), '1');

            const changes = before.diff(await inspector.snapshot(dir));

            expect(changes).toMatchObject({
                created: ['new.txt'],
                modified: ['change.txt'],
                deleted: ['gone.txt'],
            });
        });

        it('пустой снимок для несуществующей папки', async () => {
            expect((await inspector.snapshot(join(base, 'missing'))).entries.size).toBe(0);
        });
    });

    describe('remove', () => {
        it('удаляет ссылку, не трогая цель, и каталог рекурсивно', async () => {
            await writeFile(join(outside, 'target.txt'), 'keep');
            await symlink(outside, join(dir, 'dirlink'));
            await symlink(join(outside, 'target.txt'), join(dir, 'filelink'));
            await mkdir(join(dir, 'sub', 'deep'), { recursive: true });
            await writeFile(join(dir, 'sub', 'deep', 'f.txt'), 'x');
            await writeFile(join(dir, 'ok.txt'), 'x');
            await writeFile(join(dir, '..hidden'), 'x');

            await inspector.remove(dir, ['dirlink', 'filelink', 'sub', '..hidden']);

            expect(await kinds()).toEqual({ 'ok.txt': 'file' });
            expect(existsSync(join(outside, 'target.txt'))).toBe(true);
        });

        it('отклоняет выход за папку запуска', async () => {
            await writeFile(join(outside, 'secret.txt'), 'keep');

            for (const bad of ['../outside/secret.txt', '..', '.', 'a/b', '']) {
                await expect(inspector.remove(dir, [bad])).rejects.toBeInstanceOf(WorkspaceError);
            }
            expect(existsSync(join(outside, 'secret.txt'))).toBe(true);
        });

        it('не работает, если сама папка подменена ссылкой', async () => {
            await writeFile(join(outside, 'secret.txt'), 'keep');
            const linked = join(base, 'linked');
            await symlink(outside, linked);

            await expect(inspector.remove(linked, ['secret.txt'])).rejects.toBeInstanceOf(
                WorkspaceError,
            );
            expect(existsSync(join(outside, 'secret.txt'))).toBe(true);
        });
    });

    describe('backup / restore / dispose', () => {
        it('копии лежат вне папки запуска и возвращают содержимое', async () => {
            await writeFile(join(dir, 'a.xlsx'), 'v1');
            await writeFile(join(dir, 'b.xlsx'), 'v1');

            const handle = await inspector.backup(dir, ['a.xlsx']);
            await writeFile(join(dir, 'a.xlsx'), 'v2');
            await rm(join(dir, 'b.xlsx'));
            expect(await kinds()).toEqual({ 'a.xlsx': 'file' });

            await inspector.restore(handle, ['a.xlsx']);

            expect(await readFile(join(dir, 'a.xlsx'), 'utf8')).toBe('v1');
            await inspector.dispose(handle);
        });

        it('восстанавливает файл, замещённый ссылкой, не трогая цель ссылки', async () => {
            await writeFile(join(dir, 'a.txt'), 'v1');
            await writeFile(join(outside, 'target.txt'), 'keep');
            const handle = await inspector.backup(dir, ['a.txt']);
            await rm(join(dir, 'a.txt'));
            await symlink(join(outside, 'target.txt'), join(dir, 'a.txt'));

            await inspector.restore(handle, ['a.txt']);

            expect(await kinds()).toEqual({ 'a.txt': 'file' });
            expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('v1');
            expect(await readFile(join(outside, 'target.txt'), 'utf8')).toBe('keep');
        });

        it('dispose удаляет копии; повторный restore невозможен', async () => {
            await writeFile(join(dir, 'a.txt'), 'v1');
            const handle = await inspector.backup(dir, ['a.txt']);
            expect(await kinds()).toEqual({ 'a.txt': 'file' });

            await inspector.dispose(handle);
            await inspector.dispose(handle);

            await expect(inspector.restore(handle, ['a.txt'])).rejects.toThrow();
        });

        it('backup не копирует недопустимые имена и ссылки', async () => {
            await symlink('/etc/passwd', join(dir, 'link.txt'));

            await expect(inspector.backup(dir, ['link.txt'])).rejects.toBeInstanceOf(
                WorkspaceError,
            );
            await expect(inspector.backup(dir, ['../x'])).rejects.toBeInstanceOf(WorkspaceError);
        });
    });

    it('usageBytes учитывает содержимое подкаталогов', async () => {
        await writeFile(join(dir, 'a.txt'), 'x'.repeat(100));
        await mkdir(join(dir, 'sub'));
        await writeFile(join(dir, 'sub', 'b.bin'), 'y'.repeat(1000));

        expect(await inspector.usageBytes(dir)).toBeGreaterThanOrEqual(1100);
    });
});
