import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import {
    WorkspaceInspectorPort,
    type WorkspaceBackupHandle,
} from '../../domain/ports/workspace-inspector.port';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import {
    WorkspaceSnapshot,
    type SnapshotEntry,
    type SnapshotEntryKind,
} from '../../domain/workspace-snapshot';

/**
 * Осмотр рабочей папки на диске после скрипта. Всё через lstat: ссылки не разыменовываются.
 * Резервные копии лежат во временной папке вне рабочей папки запуска, поэтому скрипт их не видит.
 */
export class DiskWorkspaceInspector extends WorkspaceInspectorPort {
    private readonly backups = new Map<string, { dir: string; backupDir: string }>();

    constructor(private readonly backupRoot: string = tmpdir()) {
        super();
    }

    async snapshot(dir: string): Promise<WorkspaceSnapshot> {
        if ((await lstat(dir).catch(() => null)) === null) return WorkspaceSnapshot.of([]);
        await assertPlainDirectory(dir);
        const entries: SnapshotEntry[] = [];
        for (const name of await readdir(dir)) {
            const info = await lstat(join(dir, name)).catch(() => null);
            if (info === null) continue;
            const kind = kindOf(name, info);
            entries.push({
                name,
                kind,
                sizeBytes: info.size,
                hash: kind === 'file' ? await sha256(join(dir, name)) : '',
            });
        }
        return WorkspaceSnapshot.of(entries);
    }

    async usageBytes(dir: string): Promise<number> {
        return directorySize(dir);
    }

    async backup(dir: string, names: string[]): Promise<WorkspaceBackupHandle> {
        // Папка запуска создаётся лениво при первой записи: у новой копировать нечего.
        if (names.length > 0) await assertPlainDirectory(dir);
        for (const name of names) {
            assertPlainEntryName(name);
            const info = await lstat(join(dir, name)).catch(() => null);
            if (info === null || kindOf(name, info) !== 'file') throw outside();
        }
        const backupDir = await mkdtemp(join(this.backupRoot, 'agent-files-backup-'));
        try {
            for (const name of names) await copyFile(join(dir, name), join(backupDir, name));
        } catch (error) {
            await rm(backupDir, { recursive: true, force: true });
            throw error;
        }
        const id = randomUUID();
        this.backups.set(id, { dir, backupDir });
        return { id };
    }

    async restore(handle: WorkspaceBackupHandle, names: string[]): Promise<void> {
        const backup = this.backups.get(handle.id);
        if (backup === undefined) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                'Резервные копии рабочей папки не найдены',
            );
        }
        await assertPlainDirectory(backup.dir);
        for (const name of names) {
            assertPlainEntryName(name);
            // Место могло занять что угодно (ссылка, каталог): удаляется сама запись, не цель.
            await rm(join(backup.dir, name), { recursive: true, force: true });
            await copyFile(join(backup.backupDir, name), join(backup.dir, name));
        }
    }

    async remove(dir: string, names: string[]): Promise<void> {
        if ((await lstat(dir).catch(() => null)) === null) return;
        await assertPlainDirectory(dir);
        for (const name of names) assertPlainEntryName(name);
        for (const name of names) {
            // rm не переходит по символической ссылке: удаляется сама ссылка.
            await rm(join(dir, name), { recursive: true, force: true });
        }
    }

    async writeScript(dir: string, name: string, code: string): Promise<void> {
        assertPlainEntryName(name);
        await mkdir(dir, { recursive: true });
        await assertPlainDirectory(dir);
        await writeFile(join(dir, name), code, { flag: 'wx' });
    }

    async dispose(handle: WorkspaceBackupHandle): Promise<void> {
        const backup = this.backups.get(handle.id);
        if (backup === undefined) return;
        this.backups.delete(handle.id);
        await rm(backup.backupDir, { recursive: true, force: true });
    }
}

/** Сумма размеров всех записей дерева; ссылки не разыменовываются. */
async function directorySize(dir: string): Promise<number> {
    let total = 0;
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
        const path = join(dir, name);
        const info = await lstat(path).catch(() => null);
        if (info === null) continue;
        total += info.size;
        if (info.isDirectory() && !info.isSymbolicLink()) total += await directorySize(path);
    }
    return total;
}

async function sha256(path: string): Promise<string> {
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    return hash.digest('hex');
}

async function assertPlainDirectory(dir: string): Promise<void> {
    const info = await lstat(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) throw outside();
}

function kindOf(
    name: string,
    info: { isSymbolicLink(): boolean; isDirectory(): boolean; isFile(): boolean },
): SnapshotEntryKind {
    if (info.isSymbolicLink()) return 'symlink';
    if (info.isDirectory()) return 'dir';
    if (!info.isFile()) return 'invalid-name';
    return isValidName(name) ? 'file' : 'invalid-name';
}

function isValidName(name: string): boolean {
    try {
        return WorkspaceFileName.of(name).value === name;
    } catch {
        return false;
    }
}

/** Прямой потомок папки запуска: без разделителей, `.` и `..`. */
function assertPlainEntryName(name: string): void {
    const plain =
        name.length > 0 &&
        name !== '.' &&
        name !== '..' &&
        !name.includes('/') &&
        !name.includes('\\') &&
        !name.includes('\0');
    if (!plain) throw outside();
}

function outside(): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
}
