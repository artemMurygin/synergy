import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import type { WorkspaceFileName } from '../domain/workspace-file-name';

/** In-memory хранилище для тестов use case'ов: workspaceId -> имя -> содержимое. */
export class InMemoryWorkspaceStorage extends WorkspaceStoragePort {
    readonly dirs = new Map<string, Map<string, Buffer>>();
    failNextWrite = false;

    write(workspaceId: string, name: WorkspaceFileName, data: Buffer): Promise<void> {
        if (this.failNextWrite) {
            this.failNextWrite = false;
            return Promise.reject(new Error('disk failure'));
        }
        this.dir(workspaceId).set(name.value, Buffer.from(data));
        return Promise.resolve();
    }

    read(workspaceId: string, name: WorkspaceFileName): Promise<Buffer> {
        const data = this.dirs.get(workspaceId)?.get(name.value);
        if (data === undefined) {
            return Promise.reject(new WorkspaceError(WorkspaceErrorCode.NotFound, 'not found'));
        }
        return Promise.resolve(data);
    }

    remove(workspaceId: string, name: WorkspaceFileName): Promise<void> {
        this.dirs.get(workspaceId)?.delete(name.value);
        return Promise.resolve();
    }

    rename(workspaceId: string, from: WorkspaceFileName, to: WorkspaceFileName): Promise<void> {
        const dir = this.dir(workspaceId);
        const data = dir.get(from.value);
        if (data !== undefined) {
            dir.delete(from.value);
            dir.set(to.value, data);
        }
        return Promise.resolve();
    }

    list(workspaceId: string): Promise<WorkspaceFileEntry[]> {
        const dir = this.dirs.get(workspaceId) ?? new Map<string, Buffer>();
        return Promise.resolve([...dir].map(([name, data]) => ({ name, sizeBytes: data.length })));
    }

    destroy(workspaceId: string): Promise<void> {
        this.dirs.delete(workspaceId);
        return Promise.resolve();
    }

    private dir(workspaceId: string): Map<string, Buffer> {
        let dir = this.dirs.get(workspaceId);
        if (dir === undefined) {
            dir = new Map();
            this.dirs.set(workspaceId, dir);
        }
        return dir;
    }
}
