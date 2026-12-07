import type { WorkspaceSnapshot } from '../workspace-snapshot';

/** Низкоуровневый осмотр папки на диске: то, что мог оставить скрипт. */
export abstract class WorkspaceInspectorPort {
    /** Включая симлинки, каталоги и недопустимые имена. */
    abstract snapshot(workspaceId: string): Promise<WorkspaceSnapshot>;
    /** Удаляет без перехода по ссылкам. */
    abstract removeEntries(workspaceId: string, names: string[]): Promise<void>;
    /** Служебный HOME/TMPDIR скрипта и LibreOffice; со `scope` — свой подкаталог операции. */
    abstract execDir(workspaceId: string, scope?: string): Promise<string>;
    /** Без `scope` очищает весь служебный каталог, со `scope` только подкаталог операции. */
    abstract clearExecDir(workspaceId: string, scope?: string): Promise<void>;
}
