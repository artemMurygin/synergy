import { randomUUID } from 'node:crypto';
import {
    lstat,
    mkdir,
    readdir,
    readFile,
    realpath,
    rename,
    rm,
    stat,
    unlink,
    writeFile,
} from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import type { WorkspaceFileName } from '../domain/workspace-file-name';

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
export const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const TEMP_PREFIX = '.tmp-';
/** Маркер своего каталога запуска: без него подметание не удаляет каталог (даже с именем-UUID). */
export const MARKER_NAME = '.agent-workspace';
/** Суффикс служебного каталога скрипта `<uuid>.exec` рядом с рабочей папкой. */
export const EXEC_SUFFIX = '.exec';

/**
 * Рабочие папки запусков на диске: `<root>/<uuid>/<имя>`. Перед каждым доступом проверяются
 * realpath каталога запуска и lstat файла (символические ссылки отклоняются); запись идёт
 * через временный файл и rename, поэтому частичных файлов не остаётся.
 */
export class DiskWorkspaceStorage extends WorkspaceStoragePort {
    constructor(
        private readonly root: string,
        private readonly logger?: PinoLogger,
    ) {
        super();
    }

    async onModuleInit(): Promise<void> {
        await this.sweepStale();
    }

    /** Страховка: удаляет каталоги запусков (uuid) и служебные `<uuid>.exec` старше суток; трогает только каталоги с маркером модуля. */
    async sweepStale(now: number = Date.now()): Promise<void> {
        let entries;
        try {
            entries = await readdir(this.root, { withFileTypes: true });
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                this.logger?.warn({ err, root: this.root }, 'Workspace root is not readable');
            }
            return;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            const isExec =
                entry.name.endsWith(EXEC_SUFFIX) &&
                WORKSPACE_ID.test(entry.name.slice(0, -EXEC_SUFFIX.length));
            if (!isExec && !WORKSPACE_ID.test(entry.name)) continue;
            const path = join(this.root, entry.name);
            try {
                const info = await lstat(path);
                if (now - info.mtimeMs <= STALE_AFTER_MS) continue;
                if (isExec) {
                    // Служебный каталог скрипта маркера не имеет: имя `<uuid>.exec` достаточно.
                    await rm(path, { recursive: true, force: true });
                    continue;
                }
                const marker = await lstat(join(path, MARKER_NAME)).catch(() => null);
                if (marker?.isFile() !== true) continue;
                await rm(path, { recursive: true, force: true });
            } catch (err) {
                this.logger?.warn({ err, workspaceId: entry.name }, 'Stale workspace sweep failed');
            }
        }
    }

    async write(workspaceId: string, name: WorkspaceFileName, data: Buffer): Promise<void> {
        const dir = await this.ensureDir(workspaceId);
        const target = join(dir, name.value);
        await this.assertNotSymlink(target);
        const temp = join(dir, `${TEMP_PREFIX}${randomUUID()}`);
        try {
            await writeFile(temp, data, { flag: 'wx' });
            await rename(temp, target);
        } catch (error) {
            await unlink(temp).catch(() => undefined);
            throw error;
        }
    }

    async read(workspaceId: string, name: WorkspaceFileName): Promise<Buffer> {
        const path = await this.existingFile(workspaceId, name);
        return readFile(path);
    }

    async remove(workspaceId: string, name: WorkspaceFileName): Promise<void> {
        const path = await this.existingFile(workspaceId, name);
        await unlink(path);
    }

    async rename(
        workspaceId: string,
        from: WorkspaceFileName,
        to: WorkspaceFileName,
    ): Promise<void> {
        const source = await this.existingFile(workspaceId, from);
        const target = join(this.dirPath(workspaceId), to.value);
        await this.assertNotSymlink(target);
        await rename(source, target);
    }

    async list(workspaceId: string): Promise<WorkspaceFileEntry[]> {
        const dir = this.dirPath(workspaceId);
        if ((await lstat(dir).catch(() => null)) === null) return [];
        await this.assertInside(dir);
        const result: WorkspaceFileEntry[] = [];
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            if (
                !entry.isFile() ||
                entry.name === MARKER_NAME ||
                entry.name.startsWith(TEMP_PREFIX)
            ) {
                continue;
            }
            const info = await stat(join(dir, entry.name));
            result.push({ name: entry.name, sizeBytes: info.size });
        }
        return result;
    }

    async destroy(workspaceId: string): Promise<void> {
        // rm не следует за символической ссылкой на сам каталог: удаляется только ссылка.
        const dir = this.dirPath(workspaceId);
        await rm(dir, { recursive: true, force: true });
        // Служебный каталог скрипта и LibreOffice тоже принадлежит запуску.
        await rm(`${dir}${EXEC_SUFFIX}`, { recursive: true, force: true });
    }

    private dirPath(workspaceId: string): string {
        if (!WORKSPACE_ID.test(workspaceId)) throw outside();
        return join(this.root, workspaceId);
    }

    private async ensureDir(workspaceId: string): Promise<string> {
        const dir = this.dirPath(workspaceId);
        const existing = await lstat(dir).catch(() => null);
        if (existing === null) {
            await mkdir(dir, { recursive: true });
            await writeFile(join(dir, MARKER_NAME), '', { flag: 'wx' });
        }
        await this.assertInside(dir);
        return dir;
    }

    /** Каталог запуска: настоящий каталог (не ссылка), realpath внутри realpath корня. */
    private async assertInside(dir: string): Promise<void> {
        const info = await lstat(dir);
        if (info.isSymbolicLink() || !info.isDirectory()) throw outside();
        const realRoot = await realpath(this.root);
        const realDir = await realpath(dir);
        if (!realDir.startsWith(realRoot + sep)) throw outside();
    }

    private async assertNotSymlink(path: string): Promise<void> {
        const info = await lstat(path).catch(() => null);
        if (info?.isSymbolicLink() === true) throw outside();
    }

    private async existingFile(workspaceId: string, name: WorkspaceFileName): Promise<string> {
        const dir = this.dirPath(workspaceId);
        if ((await lstat(dir).catch(() => null)) === null) throw notFound(name);
        await this.assertInside(dir);
        const path = join(dir, name.value);
        const info = await lstat(path).catch(() => null);
        if (info === null) throw notFound(name);
        if (info.isSymbolicLink() || !info.isFile()) throw outside();
        const realDir = await realpath(dir);
        if (!(await realpath(path)).startsWith(realDir + sep)) throw outside();
        return path;
    }
}

function outside(): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
}

function notFound(name: WorkspaceFileName): WorkspaceError {
    return new WorkspaceError(
        WorkspaceErrorCode.NotFound,
        `Файл «${name.value}» не найден в рабочей папке`,
    );
}
