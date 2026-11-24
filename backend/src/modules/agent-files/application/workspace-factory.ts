import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { RunWorkspace } from '../domain/run-workspace';
import { WorkspaceLimits } from '../domain/workspace-limits';

interface RunEntry {
    id: string;
    workspace: RunWorkspace;
}

/**
 * Рабочая папка запуска: создаётся лениво при первом обращении, одна на запуск.
 * Удаление (папка на диске и закрытие учёта) регистрируется в `ctx.onFinish`.
 */
@Injectable()
export class WorkspaceFactory {
    private readonly runs = new WeakMap<AgentRunContext, RunEntry>();

    constructor(
        private readonly storage: WorkspaceStoragePort,
        private readonly limits: WorkspaceLimits,
    ) {}

    forRun(ctx: AgentRunContext): RunWorkspace {
        return this.entry(ctx).workspace;
    }

    /** Идентификатор папки запуска в хранилище; папка должна быть создана через forRun. */
    workspaceIdOf(ctx: AgentRunContext): string {
        const existing = this.runs.get(ctx);
        if (existing === undefined) {
            throw new WorkspaceError(WorkspaceErrorCode.Closed, 'Рабочая папка запуска не создана');
        }
        return existing.id;
    }

    private entry(ctx: AgentRunContext): RunEntry {
        const existing = this.runs.get(ctx);
        if (existing !== undefined) return existing;

        const created: RunEntry = { id: randomUUID(), workspace: new RunWorkspace(this.limits) };
        this.runs.set(ctx, created);
        ctx.onFinish(async () => {
            created.workspace.close();
            await this.storage.destroy(created.id);
        });
        return created;
    }
}
