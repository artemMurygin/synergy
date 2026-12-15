import {
    ScriptRunnerPort,
    type ScriptRunInput,
    type ScriptRunOutput,
} from '../../domain/ports/script-runner.port';
import {
    WorkspaceInspectorPort,
    type WorkspaceBackupHandle,
} from '../../domain/ports/workspace-inspector.port';
import {
    WorkspaceSnapshot,
    type SnapshotEntry,
    type SnapshotEntryKind,
} from '../../domain/workspace-snapshot';

export interface FakeFile {
    kind: SnapshotEntryKind;
    content: string;
}

/** Инспектор-двойник: «диск» — Map имя -> запись; хэш — содержимое. */
export class FakeWorkspaceInspector extends WorkspaceInspectorPort {
    files = new Map<string, FakeFile>();
    readonly removed: string[][] = [];
    readonly restored: string[][] = [];
    readonly scripts = new Map<string, string>();
    readonly disposed: string[] = [];
    private readonly backups = new Map<string, Map<string, FakeFile>>();
    /** Объём папки, который вернёт `usageBytes`; `null` — сумма содержимого файлов. */
    usage: number | null = null;
    private counter = 0;

    put(name: string, content: string, kind: SnapshotEntryKind = 'file'): void {
        this.files.set(name, { kind, content });
    }

    snapshot(): Promise<WorkspaceSnapshot> {
        const entries: SnapshotEntry[] = [...this.files].map(([name, file]) => ({
            name,
            kind: file.kind,
            sizeBytes: file.content.length,
            hash: file.kind === 'file' ? file.content : '',
        }));
        return Promise.resolve(WorkspaceSnapshot.of(entries));
    }

    usageBytes(): Promise<number> {
        if (this.usage !== null) return Promise.resolve(this.usage);
        let total = 0;
        for (const file of this.files.values()) total += file.content.length;
        return Promise.resolve(total);
    }

    backup(_dir: string, names: string[]): Promise<WorkspaceBackupHandle> {
        this.counter += 1;
        const id = `b${String(this.counter)}`;
        const copy = new Map<string, FakeFile>();
        for (const name of names) {
            const file = this.files.get(name);
            if (file !== undefined) copy.set(name, { ...file });
        }
        this.backups.set(id, copy);
        return Promise.resolve({ id });
    }

    restore(handle: WorkspaceBackupHandle, names: string[]): Promise<void> {
        this.restored.push(names);
        for (const name of names) {
            const file = this.backups.get(handle.id)?.get(name);
            if (file !== undefined) this.files.set(name, { ...file });
        }
        return Promise.resolve();
    }

    remove(_dir: string, names: string[]): Promise<void> {
        this.removed.push(names);
        for (const name of names) this.files.delete(name);
        return Promise.resolve();
    }

    writeScript(_dir: string, name: string, code: string): Promise<void> {
        this.scripts.set(name, code);
        this.files.set(name, { kind: 'file', content: code });
        return Promise.resolve();
    }

    dispose(handle: WorkspaceBackupHandle): Promise<void> {
        this.disposed.push(handle.id);
        this.backups.delete(handle.id);
        return Promise.resolve();
    }
}

/** Раннер-двойник: `onRun` меняет «диск», `failWith` имитирует сбой запуска. */
export class FakeScriptRunner extends ScriptRunnerPort {
    readonly calls: ScriptRunInput[] = [];
    output: ScriptRunOutput = {
        exitCode: 0,
        output: '',
        truncated: false,
        timedOut: false,
        durationMs: 5,
    };
    onRun: (input: ScriptRunInput) => void = () => undefined;
    failWith: Error | null = null;
    /** Если задан, запуск ждёт его завершения до возврата результата. */
    gate: (() => Promise<void>) | null = null;
    /** Запуск «висит», пока его не прервут сигналом. */
    hangUntilAborted = false;

    async run(input: ScriptRunInput): Promise<ScriptRunOutput> {
        this.calls.push(input);
        if (this.failWith !== null) throw this.failWith;
        this.onRun(input);
        if (this.gate !== null) await this.gate();
        if (this.hangUntilAborted) {
            await new Promise<void>((resolve) => {
                if (input.signal?.aborted === true) resolve();
                input.signal?.addEventListener('abort', () => {
                    resolve();
                });
            });
            return { ...this.output, exitCode: null };
        }
        return this.output;
    }
}
