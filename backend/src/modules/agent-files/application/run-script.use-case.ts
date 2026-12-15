import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability';
import type { RunWorkspace } from '../domain/run-workspace';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import type {
    WorkspaceBackupHandle,
    WorkspaceInspectorPort,
} from '../domain/ports/workspace-inspector.port';
import type { ScriptRunnerPort } from '../domain/ports/script-runner.port';
import type { ScriptExecutionLimits } from '../domain/script-execution-limits';
import type { ScriptRequest } from '../domain/script-request';
import { ScriptResult } from '../domain/script-result';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import {
    WorkspaceSnapshot,
    type SnapshotEntry,
    type WorkspaceChanges,
} from '../domain/workspace-snapshot';
import type { VerificationLedgers } from './verification-ledgers';
import type { WorkspaceFactory } from './workspace-factory';

/** Отдельный от рендера семафор запусков скриптов (по смыслу `RenderSemaphore`). */
export interface ScriptSlots {
    acquire(deadlineAt: number): Promise<() => void>;
}

/** Служебный файл учёта папки, который создаёт хранилище; в сверку не входит. */
const STORAGE_MARKER = '.agent-workspace';
const LIMIT_REASON = 'превышен лимит рабочей папки';

/**
 * Запуск скрипта агента в рабочей папке: слот -> снимок и копии -> запуск -> снимок -> сверка.
 * Отклонённые записи удаляются; при превышении лимитов папки созданные удаляются, изменённые
 * восстанавливаются; изменённые файлы с исчерпанным лимитом кругов восстанавливаются.
 * Текст скрипта и вывод в лог не попадают.
 */
export class RunScriptUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly ledgers: VerificationLedgers,
        private readonly slots: ScriptSlots,
        private readonly inspector: WorkspaceInspectorPort,
        private readonly runner: ScriptRunnerPort,
        private readonly limits: ScriptExecutionLimits,
        /** Путь рабочей папки запуска на диске по её идентификатору. */
        private readonly dirOf: (workspaceId: string) => string,
        private readonly logger?: PinoLogger,
    ) {}

    async execute(ctx: AgentRunContext, request: ScriptRequest): Promise<ScriptResult> {
        const workspace = this.factory.forRun(ctx);
        if (request.fileName !== null && !workspace.has(request.fileName)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${request.fileName.value}» не найден в рабочей папке`,
            );
        }
        const dir = this.dirOf(this.factory.workspaceIdOf(ctx));
        const ledger = this.ledgers.for(ctx);

        const release = await this.acquireSlot();
        const serviceName = `.script-${randomUUID()}.cjs`;
        let backup: WorkspaceBackupHandle | null = null;
        try {
            const before = withoutService(await this.inspector.snapshot(dir), [serviceName]);
            backup = await this.inspector.backup(dir, fileNames(before));

            let scriptName = request.fileName?.value ?? serviceName;
            if (request.code !== null) {
                await this.inspector.writeScript(dir, serviceName, request.code);
                scriptName = serviceName;
            }
            const scriptPath = join(dir, scriptName);
            const run = await this.runner.run({
                workspaceDir: dir,
                scriptPath,
                timeoutSec: request.timeoutSec,
            });
            const after = withoutService(await this.inspector.snapshot(dir), [serviceName]);
            const changes = before.diff(after);

            if (changes.rejected.length > 0) {
                await this.inspector.remove(
                    dir,
                    changes.rejected.map((entry) => entry.name),
                );
            }

            const notes: string[] = [];
            let modified = changes.modified;
            const blocked: string[] = [];
            for (const name of modified) {
                try {
                    ledger.assertEditable(name);
                } catch (error) {
                    blocked.push(name);
                    notes.push(`«${name}»: ${(error as Error).message}`);
                }
            }
            if (blocked.length > 0) {
                await this.inspector.restore(backup, blocked);
                modified = modified.filter((name) => !blocked.includes(name));
            }

            const result = await this.reconcile({
                dir,
                ctx,
                backup,
                before,
                after,
                changes: { ...changes, modified },
                blocked,
            });
            for (const name of changes.deleted) ledger.forget(name);

            this.logger?.info(
                {
                    durationMs: run.durationMs,
                    exitCode: run.exitCode,
                    timedOut: run.timedOut,
                    outputChars: run.output.length,
                    rolledBack: result.rolledBack,
                },
                'Script finished',
            );
            const prefix = [...(result.rolledBack ? [LIMIT_REASON] : []), ...notes];
            return ScriptResult.of({
                exitCode: run.exitCode,
                output: prefix.length === 0 ? run.output : `${prefix.join('\n')}\n${run.output}`,
                truncated: run.truncated,
                timedOut: run.timedOut,
                durationMs: run.durationMs,
                changes: result.changes,
                outputMaxChars: this.limits.outputMaxChars,
                rolledBack: result.rolledBack,
            });
        } finally {
            try {
                await this.inspector.remove(dir, [serviceName]);
            } finally {
                try {
                    if (backup !== null) await this.inspector.dispose(backup);
                } finally {
                    release();
                }
            }
        }
    }

    private async acquireSlot(): Promise<() => void> {
        try {
            return await this.slots.acquire(Date.now() + this.limits.queueWaitSec * 1000);
        } catch {
            throw new WorkspaceError(
                WorkspaceErrorCode.ScriptBusy,
                'Все слоты запуска скриптов заняты, повторите позже',
            );
        }
    }

    /** Лимиты папки и учёт запуска; при превышении откатывает созданное и изменённое. */
    private async reconcile(input: {
        dir: string;
        ctx: AgentRunContext;
        backup: WorkspaceBackupHandle;
        before: WorkspaceSnapshot;
        after: WorkspaceSnapshot;
        changes: WorkspaceChanges;
        blocked: string[];
    }): Promise<{ changes: WorkspaceChanges; rolledBack: boolean }> {
        const { dir, backup, before, after, changes, blocked } = input;
        const workspace = this.factory.forRun(input.ctx);
        const sizeOf = (name: string): number =>
            (blocked.includes(name) ? before : after).entries.get(name)?.sizeBytes ?? 0;
        const finalNames = [...after.entries.values()]
            .filter((entry) => entry.kind === 'file' && isAccepted(entry, changes))
            .map((entry) => entry.name);
        const total = finalNames.reduce((sum, name) => sum + sizeOf(name), 0);
        const { maxFiles, maxBytes } = workspace.limits;

        if (finalNames.length > maxFiles || total > maxBytes) {
            await this.inspector.remove(dir, changes.created);
            await this.inspector.restore(backup, [...changes.modified]);
            this.releaseDeleted(workspace, changes);
            return {
                rolledBack: true,
                changes: { ...changes, created: [], modified: [] },
            };
        }

        this.releaseDeleted(workspace, changes);
        const resized = changes.modified
            .map((name) => ({
                name,
                delta: sizeOf(name) - workspace.sizeOf(WorkspaceFileName.of(name)),
            }))
            .sort((a, b) => a.delta - b.delta);
        for (const { name } of resized) workspace.resize(WorkspaceFileName.of(name), sizeOf(name));
        for (const name of changes.created)
            workspace.reserve(WorkspaceFileName.of(name), sizeOf(name));
        return { changes, rolledBack: false };
    }

    private releaseDeleted(workspace: RunWorkspace, changes: WorkspaceChanges): void {
        for (const name of changes.deleted) {
            const fileName = WorkspaceFileName.of(name);
            if (workspace.has(fileName)) workspace.release(fileName);
        }
    }
}

function isAccepted(entry: SnapshotEntry, changes: WorkspaceChanges): boolean {
    return !changes.rejected.some((rejected) => rejected.name === entry.name);
}

function fileNames(snapshot: WorkspaceSnapshot): string[] {
    return [...snapshot.entries.values()]
        .filter((entry) => entry.kind === 'file')
        .map((entry) => entry.name);
}

function withoutService(snapshot: WorkspaceSnapshot, extra: string[]): WorkspaceSnapshot {
    const skip = new Set([STORAGE_MARKER, ...extra]);
    return WorkspaceSnapshot.of([...snapshot.entries.values()].filter((e) => !skip.has(e.name)));
}
