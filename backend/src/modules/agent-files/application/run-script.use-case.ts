import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability';
import {
    ScriptTimeoutError,
    WorkspaceError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../domain/errors';
import type { ExecutionSlots } from '../domain/execution-slots';
import type { IsolationMode } from '../domain/isolation-mode';
import type { ScriptRunnerPort } from '../domain/ports/script-runner.port';
import type { WorkspaceInspectorPort } from '../domain/ports/workspace-inspector.port';
import type { SandboxLimits } from '../domain/sandbox-limits';
import type { ScriptRequest } from '../domain/script-request';
import { ScriptResult } from '../domain/script-result';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import type { WorkspaceFactory } from './workspace-factory';

/**
 * Запуск скрипта агента в рабочей папке: слот -> снимок до -> запуск -> снимок после -> сверка учёта.
 * Превышение лимитов папки откатывает созданные и изменённые файлы; симлинки, каталоги и плохие
 * имена удаляются. Текст скрипта и вывод в лог не попадают.
 */
@Injectable()
export class RunScriptUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly slots: ExecutionSlots,
        private readonly inspector: WorkspaceInspectorPort,
        private readonly runner: ScriptRunnerPort,
        private readonly limits: SandboxLimits,
        private readonly mode: IsolationMode,
        private readonly queueWaitSec: number,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(RunScriptUseCase.name);
    }

    async execute(ctx: AgentRunContext, request: ScriptRequest): Promise<ScriptResult> {
        const workspace = this.factory.forRun(ctx);
        if (request.file !== null && !workspace.has(request.file)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл скрипта не найден');
        }
        const workspaceId = this.factory.workspaceIdOf(ctx);

        const release = await this.slots.acquire(this.queueWaitSec * 1000);
        // Свой подкаталог на запуск: параллельные операции того же запуска не стирают друг другу файлы.
        const scope = `script-${randomUUID()}`;
        try {
            const execDir = await this.inspector.execDir(workspaceId, scope);
            const before = await this.inspector.snapshot(workspaceId);
            const run = await this.runner.run({
                workspaceId,
                execDir,
                request,
                limits: this.limits,
                mode: this.mode,
            });
            const after = await this.inspector.snapshot(workspaceId);

            const { changes, overLimit } = workspace.reconcile(before, after);
            if (overLimit !== null) {
                const doomed = [...changes.created, ...changes.modified];
                await this.inspector.removeEntries(workspaceId, doomed);
                await this.removeRejected(workspaceId, changes.rejected);
                for (const name of [...changes.modified, ...changes.removed]) {
                    const fileName = WorkspaceFileName.of(name);
                    if (workspace.has(fileName)) workspace.release(fileName);
                }
                this.logger.warn(
                    {
                        language: request.language,
                        durationMs: run.durationMs,
                        result: 'over_limit',
                    },
                    'Script exceeded workspace limits',
                );
                throw new WorkspaceLimitError(overLimit.code, overLimit.message, overLimit.limit);
            }
            await this.removeRejected(workspaceId, changes.rejected);
            if (run.timedOut) {
                this.logger.warn(
                    { language: request.language, durationMs: run.durationMs, result: 'timeout' },
                    'Script timed out',
                );
                throw new ScriptTimeoutError(request.timeoutSec);
            }

            this.logger.info(
                {
                    language: request.language,
                    durationMs: run.durationMs,
                    exitCode: run.exitCode,
                    timedOut: run.timedOut,
                    outputChars: run.stdoutStderr.length + run.truncatedChars,
                },
                'Script finished',
            );
            return ScriptResult.of({
                exitCode: run.exitCode,
                output: run.stdoutStderr,
                truncatedChars: run.truncatedChars,
                timedOut: run.timedOut,
                durationMs: run.durationMs,
                changes,
                outputMaxChars: this.limits.outputMaxChars,
            });
        } finally {
            try {
                await this.inspector.clearExecDir(workspaceId, scope);
            } finally {
                release();
            }
        }
    }

    private async removeRejected(
        workspaceId: string,
        rejected: readonly { name: string }[],
    ): Promise<void> {
        if (rejected.length === 0) return;
        await this.inspector.removeEntries(
            workspaceId,
            rejected.map((entry) => entry.name),
        );
    }
}
