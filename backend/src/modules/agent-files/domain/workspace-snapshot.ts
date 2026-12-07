import { WorkspaceFileName } from './workspace-file-name';

export type SnapshotEntryKind = 'file' | 'symlink' | 'dir' | 'invalid-name';

export interface SnapshotEntry {
    name: string;
    size: number;
    mtimeMs: number;
    kind: SnapshotEntryKind;
}

export interface RejectedEntry {
    name: string;
    kind: Exclude<SnapshotEntryKind, 'file'>;
}

export interface WorkspaceChanges {
    created: string[];
    modified: string[];
    removed: string[];
    rejected: RejectedEntry[];
}

/** Снимок содержимого папки на диске (включая симлинки, каталоги и недопустимые имена). */
export class WorkspaceSnapshot {
    private constructor(readonly entries: readonly SnapshotEntry[]) {
        Object.freeze(this);
    }

    static of(entries: readonly SnapshotEntry[]): WorkspaceSnapshot {
        return new WorkspaceSnapshot([...entries]);
    }

    /** Что изменилось от этого снимка (до) к `after`. Отклонённые записи в created/modified не попадают. */
    diff(after: WorkspaceSnapshot): WorkspaceChanges {
        const before = new Map(
            this.entries.filter((e) => e.kind === 'file').map((e) => [e.name, e]),
        );
        const changes: WorkspaceChanges = { created: [], modified: [], removed: [], rejected: [] };
        const present = new Set<string>();
        for (const entry of after.entries) {
            const rejectedKind = rejection(entry);
            if (rejectedKind !== null) {
                changes.rejected.push({ name: entry.name, kind: rejectedKind });
                continue;
            }
            present.add(entry.name);
            const previous = before.get(entry.name);
            if (previous === undefined) changes.created.push(entry.name);
            else if (previous.size !== entry.size || previous.mtimeMs !== entry.mtimeMs) {
                changes.modified.push(entry.name);
            }
        }
        for (const name of before.keys()) {
            if (!present.has(name)) changes.removed.push(name);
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
