import { WorkspaceInspectorPort } from '../../domain/ports/workspace-inspector.port';
import { type SnapshotEntry, WorkspaceSnapshot } from '../../domain/workspace-snapshot';

/** Двойник осмотра папки: записи в памяти, `entries` меняет «скрипт» из FakeScriptRunner.onRun. */
export class FakeWorkspaceInspector extends WorkspaceInspectorPort {
    entries: SnapshotEntry[] = [];
    readonly removed: string[][] = [];
    readonly clearedExec: string[] = [];
    readonly execDirs: string[] = [];

    snapshot(): Promise<WorkspaceSnapshot> {
        return Promise.resolve(WorkspaceSnapshot.of(this.entries));
    }

    removeEntries(_workspaceId: string, names: string[]): Promise<void> {
        this.removed.push(names);
        this.entries = this.entries.filter((e) => !names.includes(e.name));
        return Promise.resolve();
    }

    execDir(workspaceId: string, scope?: string): Promise<string> {
        this.execDirs.push(workspaceId);
        return Promise.resolve(
            scope === undefined ? `/exec/${workspaceId}` : `/exec/${workspaceId}/${scope}`,
        );
    }

    clearExecDir(workspaceId: string): Promise<void> {
        this.clearedExec.push(workspaceId);
        return Promise.resolve();
    }
}
