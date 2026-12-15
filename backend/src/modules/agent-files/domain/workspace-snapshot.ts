import { WorkspaceFileName } from './workspace-file-name';

export type SnapshotEntryKind = 'file' | 'symlink' | 'dir' | 'invalid-name';

export interface SnapshotEntry {
    name: string;
    kind: SnapshotEntryKind;
    sizeBytes: number;
    /** Хэш содержимого; для не-файлов пустая строка. */
    hash: string;
}

export interface RejectedEntry {
    name: string;
    kind: Exclude<SnapshotEntryKind, 'file'>;
}

export interface WorkspaceChanges {
    created: string[];
    modified: string[];
    deleted: string[];
    rejected: RejectedEntry[];
}

/** Снимок содержимого папки на диске (включая ссылки, каталоги и недопустимые имена). */
export class WorkspaceSnapshot {
    private constructor(readonly entries: ReadonlyMap<string, SnapshotEntry>) {
        Object.freeze(this);
    }

    static of(entries: readonly SnapshotEntry[]): WorkspaceSnapshot {
        return new WorkspaceSnapshot(new Map(entries.map((entry) => [entry.name, entry])));
    }

    /** Что изменилось от этого снимка (до) к `after`; изменение определяется по хэшу. */
    diff(after: WorkspaceSnapshot): WorkspaceChanges {
        const changes: WorkspaceChanges = { created: [], modified: [], deleted: [], rejected: [] };
        const present = new Set<string>();
        for (const entry of after.entries.values()) {
            const rejectedKind = rejection(entry);
            if (rejectedKind !== null) {
                changes.rejected.push({ name: entry.name, kind: rejectedKind });
                continue;
            }
            present.add(entry.name);
            const previous = this.entries.get(entry.name);
            if (previous?.kind !== 'file') changes.created.push(entry.name);
            else if (previous.hash !== entry.hash) changes.modified.push(entry.name);
        }
        for (const entry of this.entries.values()) {
            if (entry.kind === 'file' && !present.has(entry.name)) changes.deleted.push(entry.name);
        }
        return changes;
    }
}

function rejection(entry: SnapshotEntry): RejectedEntry['kind'] | null {
    if (entry.kind !== 'file') return entry.kind;
    return isValidName(entry.name) ? null : 'invalid-name';
}

function isValidName(name: string): boolean {
    try {
        return WorkspaceFileName.of(name).value === name;
    } catch {
        return false;
    }
}
