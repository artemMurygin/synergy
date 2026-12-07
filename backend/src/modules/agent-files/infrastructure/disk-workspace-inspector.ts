import { lstat, mkdir, readdir, realpath, rm } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceInspectorPort } from '../domain/ports/workspace-inspector.port';
import {
    WorkspaceSnapshot,
    type SnapshotEntry,
    type SnapshotEntryKind,
} from '../domain/workspace-snapshot';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { EXEC_SUFFIX, MARKER_NAME, WORKSPACE_ID } from './disk-workspace-storage';

/**
 * Осмотр папки запуска на диске после скрипта. Всё через lstat: ссылки не разыменовываются;
 * удаление ограничено каталогом запуска (realpath внутри realpath корня), как в DiskWorkspaceStorage.
 */
export class DiskWorkspaceInspector extends WorkspaceInspectorPort {
    constructor(private readonly root: string) {
        super();
    }

    async snapshot(workspaceId: string): Promise<WorkspaceSnapshot> {
        const dir = this.dirPath(workspaceId);
        if ((await lstat(dir).catch(() => null)) === null) return WorkspaceSnapshot.of([]);
        await this.assertInside(dir);
        const entries: SnapshotEntry[] = [];
        for (const name of await readdir(dir)) {
            const info = await lstat(join(dir, name)).catch(() => null);
            if (info === null) continue;
            if (name === MARKER_NAME && info.isFile()) continue;
            entries.push({
                name,
                size: info.size,
                mtimeMs: info.mtimeMs,
                kind: kindOf(name, info),
            });
        }
        return WorkspaceSnapshot.of(entries);
    }

    async removeEntries(workspaceId: string, names: string[]): Promise<void> {
        const dir = this.dirPath(workspaceId);
        if ((await lstat(dir).catch(() => null)) === null) return;
        await this.assertInside(dir);
        for (const name of names) {
            if (!isPlainEntryName(name)) throw outside();
        }
        for (const name of names) {
            // rm не переходит по символической ссылке: удаляется сама ссылка.
            await rm(join(dir, name), { recursive: true, force: true });
        }
    }

    async execDir(workspaceId: string, scope?: string): Promise<string> {
        const base = this.execPath(workspaceId);
        const info = await lstat(base).catch(() => null);
        if (info !== null && (info.isSymbolicLink() || !info.isDirectory())) {
            await rm(base, { recursive: true, force: true });
        }
        await mkdir(base, { recursive: true });
        if (scope === undefined) return base;
        const path = join(base, scopeName(scope));
        await mkdir(path, { recursive: true });
        return path;
    }

    async clearExecDir(workspaceId: string, scope?: string): Promise<void> {
        const base = this.execPath(workspaceId);
        await rm(scope === undefined ? base : join(base, scopeName(scope)), {
            recursive: true,
            force: true,
        });
    }

    private dirPath(workspaceId: string): string {
        if (!WORKSPACE_ID.test(workspaceId)) throw outside();
        return join(this.root, workspaceId);
    }

    private execPath(workspaceId: string): string {
        return `${this.dirPath(workspaceId)}${EXEC_SUFFIX}`;
    }

    private async assertInside(dir: string): Promise<void> {
        const info = await lstat(dir);
        if (info.isSymbolicLink() || !info.isDirectory()) throw outside();
        const realRoot = await realpath(this.root);
        if (!(await realpath(dir)).startsWith(realRoot + sep)) throw outside();
    }
}

function kindOf(
    name: string,
    info: { isSymbolicLink(): boolean; isDirectory(): boolean },
): SnapshotEntryKind {
    let kind: SnapshotEntryKind;
    if (info.isSymbolicLink()) kind = 'symlink';
    else if (info.isDirectory()) kind = 'dir';
    else kind = isValidName(name) ? 'file' : 'invalid-name';
    return kind;
}

function isValidName(name: string): boolean {
    try {
        return WorkspaceFileName.of(name).value === name;
    } catch {
        return false;
    }
}

/** Прямой потомок папки запуска: без разделителей, `.` и `..`. */
function isPlainEntryName(name: string): boolean {
    return (
        name.length > 0 &&
        name !== '.' &&
        name !== '..' &&
        !name.includes('/') &&
        !name.includes('\\') &&
        !name.includes('\0')
    );
}

function scopeName(scope: string): string {
    if (!isPlainEntryName(scope)) throw outside();
    return scope;
}

function outside(): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
}
