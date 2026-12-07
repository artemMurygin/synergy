import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceError } from '../../domain/errors';
import { DiskWorkspaceInspector } from '../../infrastructure/disk-workspace-inspector';

describe('DiskWorkspaceInspector', () => {
    let base: string;
    let root: string;
    let outside: string;
    let inspector: DiskWorkspaceInspector;
    let id: string;
    let dir: string;

    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'disk-insp-'));
        root = join(base, 'root');
        outside = join(base, 'outside');
        await mkdir(root);
        await mkdir(outside);
        inspector = new DiskWorkspaceInspector(root);
        id = randomUUID();
        dir = join(root, id);
        await mkdir(dir);
        await writeFile(join(dir, '.agent-workspace'), '');
    });

    afterEach(async () => {
        await rm(base, { recursive: true, force: true });
    });

    const kinds = async (): Promise<Record<string, string>> =>
        Object.fromEntries((await inspector.snapshot(id)).entries.map((e) => [e.name, e.kind]));

    describe('snapshot', () => {
        it('различает файл, ссылку на /etc/passwd, каталог и недопустимое имя без перехода по ссылкам', async () => {
            await writeFile(join(dir, 'a.txt'), 'hello');
            await symlink('/etc/passwd', join(dir, 'link.txt'));
            await mkdir(join(dir, 'sub'));
            await writeFile(join(dir, '..hidden'), 'x');

            const snapshot = await inspector.snapshot(id);

            expect(await kinds()).toEqual({
                'a.txt': 'file',
                'link.txt': 'symlink',
                sub: 'dir',
                '..hidden': 'invalid-name',
            });
            expect(snapshot.entries.find((e) => e.name === 'a.txt')?.size).toBe(5);
        });

        it('не показывает маркер модуля, но показывает файлы .tmp- как недопустимые имена', async () => {
            await writeFile(join(dir, '.agent-workspace'), '');
            await writeFile(join(dir, '.tmp-123'), 'x');

            expect(await kinds()).toEqual({ '.tmp-123': 'invalid-name' });
        });

        it('execDir и clearExecDir со scope работают в подкаталоге и не трогают соседний', async () => {
            const a = await inspector.execDir(id, 'a');
            const b = await inspector.execDir(id, 'b');
            await writeFile(join(b, 'f'), 'x');

            await inspector.clearExecDir(id, 'a');

            expect(await lstat(a).catch(() => null)).toBeNull();
            expect((await lstat(join(b, 'f'))).isFile()).toBe(true);
        });

        it('пустой снимок для несуществующей папки', async () => {
            expect((await inspector.snapshot(randomUUID())).entries).toEqual([]);
        });

        it('отклоняет идентификатор, не являющийся uuid', async () => {
            await expect(inspector.snapshot('../outside')).rejects.toBeInstanceOf(WorkspaceError);
        });
    });

    describe('removeEntries', () => {
        it('удаляет ссылку, не трогая её цель, и вложенный каталог рекурсивно', async () => {
            await writeFile(join(outside, 'target.txt'), 'keep');
            await symlink(outside, join(dir, 'dirlink'));
            await symlink(join(outside, 'target.txt'), join(dir, 'filelink'));
            await mkdir(join(dir, 'sub', 'deep'), { recursive: true });
            await writeFile(join(dir, 'sub', 'deep', 'f.txt'), 'x');
            await writeFile(join(dir, 'ok.txt'), 'x');

            await inspector.removeEntries(id, ['dirlink', 'filelink', 'sub']);

            expect(await kinds()).toEqual({ 'ok.txt': 'file' });
            expect(existsSync(join(outside, 'target.txt'))).toBe(true);
        });

        it('удаляет файл с недопустимым именем', async () => {
            await writeFile(join(dir, '..hidden'), 'x');

            await inspector.removeEntries(id, ['..hidden']);

            expect(await kinds()).toEqual({});
        });

        it('отклоняет выход за папку запуска', async () => {
            await writeFile(join(outside, 'secret.txt'), 'keep');

            for (const bad of ['../../outside/secret.txt', '..', '.', 'a/b', '']) {
                await expect(inspector.removeEntries(id, [bad])).rejects.toBeInstanceOf(
                    WorkspaceError,
                );
            }
            expect(existsSync(join(outside, 'secret.txt'))).toBe(true);
        });

        it('не работает, если сам каталог запуска подменён ссылкой', async () => {
            const other = randomUUID();
            await writeFile(join(outside, 'secret.txt'), 'keep');
            await symlink(outside, join(root, other));

            await expect(inspector.removeEntries(other, ['secret.txt'])).rejects.toBeInstanceOf(
                WorkspaceError,
            );
            expect(existsSync(join(outside, 'secret.txt'))).toBe(true);
        });
    });

    describe('execDir', () => {
        it('создаёт <root>/<uuid>.exec вне папки запуска и очищает его', async () => {
            const exec = await inspector.execDir(id);

            expect(exec).toBe(join(root, `${id}.exec`));
            await writeFile(join(exec, 'script.py'), 'x');
            expect(await kinds()).toEqual({});

            await inspector.clearExecDir(id);

            expect(existsSync(exec)).toBe(false);
        });

        it('повторный вызов возвращает тот же каталог, очистка без каталога не падает', async () => {
            expect(await inspector.execDir(id)).toBe(await inspector.execDir(id));
            await inspector.clearExecDir(id);
            await expect(inspector.clearExecDir(id)).resolves.toBeUndefined();
        });

        it('заменяет ссылку на месте каталога настоящим каталогом, не трогая цель', async () => {
            await symlink(outside, join(root, `${id}.exec`));

            const exec = await inspector.execDir(id);
            await writeFile(join(exec, 'f'), 'x');

            expect(existsSync(join(outside, 'f'))).toBe(false);
        });
    });
});
