import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    rm,
    stat,
    symlink,
    utimes,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { DiskWorkspaceStorage } from './disk-workspace-storage';

const name = (raw: string): WorkspaceFileName => WorkspaceFileName.of(raw);
const DAY = 24 * 60 * 60 * 1000;

describe('DiskWorkspaceStorage', () => {
    let root: string;
    let outside: string;
    let storage: DiskWorkspaceStorage;
    let id: string;

    beforeEach(async () => {
        const base = await mkdtemp(join(tmpdir(), 'disk-ws-'));
        root = join(base, 'root');
        outside = join(base, 'outside');
        await mkdir(root);
        await mkdir(outside);
        storage = new DiskWorkspaceStorage(root);
        id = randomUUID();
    });

    afterEach(async () => {
        await rm(join(root, '..'), { recursive: true, force: true });
    });

    it('writes and reads a file, creating the run directory lazily', async () => {
        expect(existsSync(join(root, id))).toBe(false);

        await storage.write(id, name('a.txt'), Buffer.from('hello'));

        expect((await storage.read(id, name('a.txt'))).toString()).toBe('hello');
    });

    it('overwrites an existing file atomically and leaves no temp files', async () => {
        await storage.write(id, name('a.txt'), Buffer.from('one'));
        await storage.write(id, name('a.txt'), Buffer.from('two'));

        expect((await storage.read(id, name('a.txt'))).toString()).toBe('two');
        expect((await readdir(join(root, id))).sort()).toEqual(['.agent-workspace', 'a.txt']);
    });

    it('leaves no partial file when the write fails', async () => {
        await mkdir(join(root, id, 'dir.txt'), { recursive: true });

        await expect(storage.write(id, name('dir.txt'), Buffer.from('x'))).rejects.toBeDefined();

        expect(await readdir(join(root, id))).toEqual(['dir.txt']);
        expect((await stat(join(root, id, 'dir.txt'))).isDirectory()).toBe(true);
    });

    it('lists regular files with sizes and skips symlinks', async () => {
        await storage.write(id, name('a.txt'), Buffer.from('abc'));
        await symlink(outside, join(root, id, 'link'));

        expect(await storage.list(id)).toEqual([{ name: 'a.txt', sizeBytes: 3 }]);
    });

    it('lists an empty folder for a run without files', async () => {
        expect(await storage.list(id)).toEqual([]);
    });

    it('rejects reading through a symlink to a file outside', async () => {
        await writeFile(join(outside, 'secret.txt'), 'secret');
        await storage.write(id, name('a.txt'), Buffer.from('x'));
        await symlink(join(outside, 'secret.txt'), join(root, id, 'evil.txt'));

        const error = await storage.read(id, name('evil.txt')).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.PathOutside);
    });

    it('rejects writing through a symlink and leaves the target untouched', async () => {
        await writeFile(join(outside, 'secret.txt'), 'secret');
        await storage.write(id, name('a.txt'), Buffer.from('x'));
        await symlink(join(outside, 'secret.txt'), join(root, id, 'evil.txt'));

        const error = await storage
            .write(id, name('evil.txt'), Buffer.from('pwn'))
            .catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.PathOutside);
        expect((await readFile(join(outside, 'secret.txt'))).toString()).toBe('secret');
    });

    it('rejects a run directory that is a symlink out of the root', async () => {
        await symlink(outside, join(root, id));

        const error = await storage
            .write(id, name('a.txt'), Buffer.from('x'))
            .catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.PathOutside);
        expect(existsSync(join(outside, 'a.txt'))).toBe(false);
    });

    it.each(['../x', '/etc', 'a/b', ''])('rejects a bad workspace id %j', async (bad) => {
        const error = await storage.list(bad).catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.PathOutside);
    });

    it('reports a missing file as not found', async () => {
        const error = await storage.read(id, name('nope.txt')).catch((e: unknown) => e);

        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
    });

    it('removes and renames files', async () => {
        await storage.write(id, name('a.txt'), Buffer.from('x'));

        await storage.rename(id, name('a.txt'), name('b.txt'));
        expect((await storage.list(id)).map((f) => f.name)).toEqual(['b.txt']);

        await storage.remove(id, name('b.txt'));
        expect(await storage.list(id)).toEqual([]);
    });

    it('destroy removes the whole run directory and tolerates a missing one', async () => {
        await storage.write(id, name('a.txt'), Buffer.from('x'));

        await storage.destroy(id);
        await storage.destroy(id);

        expect(existsSync(join(root, id))).toBe(false);
    });

    it('does not follow a symlinked run directory on destroy', async () => {
        await writeFile(join(outside, 'keep.txt'), 'keep');
        await symlink(outside, join(root, id));

        await storage.destroy(id);

        expect(existsSync(join(outside, 'keep.txt'))).toBe(true);
    });

    describe('sweepStale', () => {
        it('removes uuid directories older than a day and keeps fresh and foreign ones (including a uuid directory without the module marker)', async () => {
            const oldId = randomUUID();
            const freshId = randomUUID();
            const foreignUuid = randomUUID();
            await storage.write(oldId, name('a.txt'), Buffer.from('x'));
            await storage.write(freshId, name('a.txt'), Buffer.from('x'));
            await mkdir(join(root, foreignUuid));
            await mkdir(join(root, 'not-a-workspace'));
            const old = new Date(Date.now() - 2 * DAY);
            await utimes(join(root, oldId), old, old);
            await utimes(join(root, foreignUuid), old, old);
            await utimes(join(root, 'not-a-workspace'), old, old);

            await storage.sweepStale();

            expect(existsSync(join(root, oldId))).toBe(false);
            expect(existsSync(join(root, freshId))).toBe(true);
            expect(existsSync(join(root, foreignUuid))).toBe(true);
            expect(existsSync(join(root, 'not-a-workspace'))).toBe(true);
        });

        it('removes stale <uuid>.exec directories and keeps fresh ones', async () => {
            const oldExec = join(root, `${randomUUID()}.exec`);
            const freshExec = join(root, `${randomUUID()}.exec`);
            const foreign = join(root, 'something.exec');
            for (const path of [oldExec, freshExec, foreign]) await mkdir(path);
            const old = new Date(Date.now() - 2 * DAY);
            await utimes(oldExec, old, old);
            await utimes(foreign, old, old);

            await storage.sweepStale();

            expect(existsSync(oldExec)).toBe(false);
            expect(existsSync(freshExec)).toBe(true);
            expect(existsSync(foreign)).toBe(true);
        });

        it('runs on module init and tolerates a missing root', async () => {
            const missing = new DiskWorkspaceStorage(join(root, 'absent'));

            await expect(missing.onModuleInit()).resolves.toBeUndefined();
        });
    });
});
