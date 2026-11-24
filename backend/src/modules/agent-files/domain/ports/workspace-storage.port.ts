import type { WorkspaceFileEntry } from '../run-workspace';
import type { WorkspaceFileName } from '../workspace-file-name';

/** Хранилище содержимого рабочей папки запуска (каталог на диске). Лимиты проверяет RunWorkspace. */
export abstract class WorkspaceStoragePort {
    /** Записывает файл целиком; частичных файлов не оставляет. */
    abstract write(workspaceId: string, name: WorkspaceFileName, data: Buffer): Promise<void>;
    abstract read(workspaceId: string, name: WorkspaceFileName): Promise<Buffer>;
    abstract remove(workspaceId: string, name: WorkspaceFileName): Promise<void>;
    abstract rename(
        workspaceId: string,
        from: WorkspaceFileName,
        to: WorkspaceFileName,
    ): Promise<void>;
    abstract list(workspaceId: string): Promise<WorkspaceFileEntry[]>;
    /** Удаляет всю папку запуска. */
    abstract destroy(workspaceId: string): Promise<void>;
}
