import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { WorkspaceInspectorPort } from '../../domain/ports/workspace-inspector.port';
import { WorkspaceStoragePort } from '../../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../../domain/run-workspace';
import type { WorkspaceFileName } from '../../domain/workspace-file-name';

/** Хранилище в памяти: `writes` фиксирует порядок записей. */
export class InMemoryStorage extends WorkspaceStoragePort {
    readonly files = new Map<string, Buffer>();
    readonly writes: string[] = [];

    write(_id: string, name: WorkspaceFileName, data: Buffer): Promise<void> {
        this.files.set(name.value, data);
        this.writes.push(name.value);
        return Promise.resolve();
    }
    read(_id: string, name: WorkspaceFileName): Promise<Buffer> {
        const data = this.files.get(name.value);
        if (data === undefined) {
            return Promise.reject(new WorkspaceError(WorkspaceErrorCode.NotFound, 'нет файла'));
        }
        return Promise.resolve(data);
    }
    remove(_id: string, name: WorkspaceFileName): Promise<void> {
        this.files.delete(name.value);
        return Promise.resolve();
    }
    rename(): Promise<void> {
        return Promise.resolve();
    }
    list(): Promise<WorkspaceFileEntry[]> {
        return Promise.resolve([]);
    }
    destroy(): Promise<void> {
        return Promise.resolve();
    }
}

/** Инспектор: служебный каталог во временной папке ОС. */
export class TempExecInspector extends WorkspaceInspectorPort {
    private root: string | undefined;

    snapshot(): never {
        throw new Error('не используется');
    }
    removeEntries(): Promise<void> {
        return Promise.resolve();
    }
    async execDir(): Promise<string> {
        this.root ??= await mkdtemp(join(tmpdir(), 'office-exec-'));
        await mkdir(this.root, { recursive: true });
        return this.root;
    }
    clearExecDir(): Promise<void> {
        return Promise.resolve();
    }
    async dispose(): Promise<void> {
        if (this.root !== undefined) await rm(this.root, { recursive: true, force: true });
    }
}
