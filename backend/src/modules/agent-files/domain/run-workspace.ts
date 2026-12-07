import { WorkspaceError, WorkspaceErrorCode, WorkspaceLimitError } from './errors';
import type { WorkspaceFileName } from './workspace-file-name';
import type { WorkspaceChanges, WorkspaceSnapshot } from './workspace-snapshot';
import type { WorkspaceLimits } from './workspace-limits';

export interface WorkspaceFileEntry {
    name: string;
    sizeBytes: number;
}

export interface LimitViolation {
    code: typeof WorkspaceErrorCode.FileCountLimit | typeof WorkspaceErrorCode.TotalSizeLimit;
    message: string;
    limit: number;
}

export interface ReconcileResult {
    changes: WorkspaceChanges;
    /** Не null — учёт не изменён, новые и изменённые файлы должен откатить вызывающий. */
    overLimit: LimitViolation | null;
}

const BYTES_IN_MEGABYTE = 1024 * 1024;

/**
 * Учёт рабочей папки одного запуска (корень агрегата): какие файлы есть и сколько они занимают.
 * Само содержимое лежит в WorkspaceStoragePort; перед каждой записью вызывающий резервирует место.
 */
export class RunWorkspace {
    private readonly files = new Map<string, number>();
    private closed = false;

    constructor(readonly limits: WorkspaceLimits) {}

    /** Резервирует новое имя; бросает WorkspaceLimitError, если лимит превышен. */
    reserve(name: WorkspaceFileName, sizeBytes: number): void {
        this.assertOpen();
        assertSize(sizeBytes);
        if (this.files.has(name.value)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NameTaken,
                `Файл «${name.value}» уже есть в рабочей папке`,
            );
        }
        if (this.files.size + 1 > this.limits.maxFiles) {
            throw new WorkspaceLimitError(
                WorkspaceErrorCode.FileCountLimit,
                `Достигнут лимит числа файлов в рабочей папке: ${String(this.limits.maxFiles)}`,
                this.limits.maxFiles,
            );
        }
        this.assertTotal(this.totalBytes() + sizeBytes);
        this.files.set(name.value, sizeBytes);
    }

    /** Меняет размер существующего файла (перезапись). */
    resize(name: WorkspaceFileName, sizeBytes: number): void {
        this.assertOpen();
        assertSize(sizeBytes);
        const current = this.requireSize(name);
        this.assertTotal(this.totalBytes() - current + sizeBytes);
        this.files.set(name.value, sizeBytes);
    }

    release(name: WorkspaceFileName): void {
        this.assertOpen();
        this.requireSize(name);
        this.files.delete(name.value);
    }

    rename(from: WorkspaceFileName, to: WorkspaceFileName): void {
        this.assertOpen();
        const size = this.requireSize(from);
        if (from.equals(to)) return;
        if (this.files.has(to.value)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NameTaken,
                `Файл «${to.value}» уже есть в рабочей папке`,
            );
        }
        this.files.delete(from.value);
        this.files.set(to.value, size);
    }

    /** Первое свободное имя: само имя или с суффиксом ` (2)`, ` (3)`. */
    freeName(name: WorkspaceFileName): WorkspaceFileName {
        let candidate = name;
        for (let n = 2; this.files.has(candidate.value); n += 1) {
            candidate = name.withSuffix(n);
        }
        return candidate;
    }

    has(name: WorkspaceFileName): boolean {
        return this.files.has(name.value);
    }

    sizeOf(name: WorkspaceFileName): number {
        return this.requireSize(name);
    }

    list(): WorkspaceFileEntry[] {
        return [...this.files].map(([name, sizeBytes]) => ({ name, sizeBytes }));
    }

    totalBytes(): number {
        let total = 0;
        for (const size of this.files.values()) total += size;
        return total;
    }

    /**
     * Сверяет учёт с диском после скрипта: обновляет размеры созданных, изменённых и удалённых
     * файлов. При превышении лимитов учёт остаётся прежним (откат файлов — за вызывающим).
     */
    reconcile(before: WorkspaceSnapshot, after: WorkspaceSnapshot): ReconcileResult {
        this.assertOpen();
        const changes = before.diff(after);
        const sizes = new Map(
            after.entries.filter((e) => e.kind === 'file').map((e) => [e.name, e.size]),
        );
        const next = new Map<string, number>();
        for (const [name, size] of this.files) {
            if (!changes.removed.includes(name)) next.set(name, size);
        }
        for (const name of [...changes.created, ...changes.modified]) {
            next.set(name, sizes.get(name) ?? 0);
        }
        const overLimit = this.violation(next);
        if (overLimit === null) {
            this.files.clear();
            for (const [name, size] of next) this.files.set(name, size);
        }
        return { changes, overLimit };
    }

    close(): void {
        this.closed = true;
    }

    isClosed(): boolean {
        return this.closed;
    }

    private requireSize(name: WorkspaceFileName): number {
        const size = this.files.get(name.value);
        if (size === undefined) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${name.value}» не найден в рабочей папке`,
            );
        }
        return size;
    }

    private violation(files: ReadonlyMap<string, number>): LimitViolation | null {
        if (files.size > this.limits.maxFiles) {
            return {
                code: WorkspaceErrorCode.FileCountLimit,
                message: `Достигнут лимит числа файлов в рабочей папке: ${String(this.limits.maxFiles)}`,
                limit: this.limits.maxFiles,
            };
        }
        let total = 0;
        for (const size of files.values()) total += size;
        if (total > this.limits.maxBytes) {
            const limitMb = Math.floor(this.limits.maxBytes / BYTES_IN_MEGABYTE);
            return {
                code: WorkspaceErrorCode.TotalSizeLimit,
                message: `Превышен лимит размера рабочей папки: ${String(limitMb)} МБ`,
                limit: this.limits.maxBytes,
            };
        }
        return null;
    }

    private assertTotal(total: number): void {
        if (total <= this.limits.maxBytes) return;
        const limitMb = Math.floor(this.limits.maxBytes / BYTES_IN_MEGABYTE);
        throw new WorkspaceLimitError(
            WorkspaceErrorCode.TotalSizeLimit,
            `Превышен лимит размера рабочей папки: ${String(limitMb)} МБ`,
            this.limits.maxBytes,
        );
    }

    private assertOpen(): void {
        if (this.closed) {
            throw new WorkspaceError(
                WorkspaceErrorCode.Closed,
                'Рабочая папка закрыта: запуск завершён',
            );
        }
    }
}

function assertSize(sizeBytes: number): void {
    if (!Number.isInteger(sizeBytes) || sizeBytes < 0) {
        throw new WorkspaceError(
            WorkspaceErrorCode.InvalidSpec,
            'Размер файла должен быть неотрицательным целым',
        );
    }
}
