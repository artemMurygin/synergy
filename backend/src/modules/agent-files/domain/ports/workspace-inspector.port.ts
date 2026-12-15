import type { WorkspaceSnapshot } from '../workspace-snapshot';

/** Непрозрачный дескриптор резервных копий файлов папки. */
export interface WorkspaceBackupHandle {
    readonly id: string;
}

/** Низкоуровневый осмотр папки на диске: то, что мог оставить скрипт. */
export abstract class WorkspaceInspectorPort {
    /** Включая ссылки, каталоги и недопустимые имена; ссылки не разыменовываются. */
    abstract snapshot(dir: string): Promise<WorkspaceSnapshot>;
    /** Объём папки в байтах, включая содержимое подкаталогов; ссылки не разыменовываются. */
    abstract usageBytes(dir: string): Promise<number>;
    /** Копии указанных файлов для отката. */
    abstract backup(dir: string, names: string[]): Promise<WorkspaceBackupHandle>;
    abstract restore(handle: WorkspaceBackupHandle, names: string[]): Promise<void>;
    /** Удаляет без перехода по ссылкам. */
    abstract remove(dir: string, names: string[]): Promise<void>;
    /** Записывает служебный файл скрипта (папка создаётся при отсутствии); существующий не перезаписывает. */
    abstract writeScript(dir: string, name: string, code: string): Promise<void>;
    abstract dispose(handle: WorkspaceBackupHandle): Promise<void>;
}
