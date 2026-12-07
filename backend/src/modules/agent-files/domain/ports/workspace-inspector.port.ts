import type { WorkspaceSnapshot } from '../workspace-snapshot';

/** Низкоуровневый осмотр папки на диске: то, что мог оставить скрипт. */
export abstract class WorkspaceInspectorPort {
    /** Включая симлинки, каталоги и недопустимые имена. */
    abstract snapshot(workspaceId: string): Promise<WorkspaceSnapshot>;
    /** Удаляет без перехода по ссылкам. */
    abstract removeEntries(workspaceId: string, names: string[]): Promise<void>;
    /** Служебный HOME/TMPDIR скрипта и LibreOffice. */
    abstract execDir(workspaceId: string): Promise<string>;
    abstract clearExecDir(workspaceId: string): Promise<void>;
}
