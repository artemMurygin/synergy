import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import type { ExecutionSlots } from '../domain/execution-slots';
import type { OfficeEnginePort } from '../domain/ports/office-engine.port';
import type { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { RecalcReport } from '../domain/recalc-report';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import type { RecalcRegistries } from './recalc-registries';
import type { WorkspaceFactory } from './workspace-factory';

/**
 * Пересчёт формул xlsx в рабочей папке: слот -> движок -> новый размер в учёте -> отчёт в реестр
 * по хэшу нового содержимого. Сбой движка уходит ошибкой, не статусом errors_found.
 */
@Injectable()
export class RecalcXlsxUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly engine: OfficeEnginePort,
        private readonly slots: ExecutionSlots,
        private readonly registries: RecalcRegistries,
        private readonly queueWaitSec: number,
    ) {}

    async execute(ctx: AgentRunContext, file: string): Promise<RecalcReport> {
        const name = WorkspaceFileName.of(file);
        if (!name.value.toLowerCase().endsWith('.xlsx')) {
            throw new WorkspaceError(WorkspaceErrorCode.NotXlsx, 'ожидался xlsx');
        }
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(name)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        }
        const workspaceId = this.factory.workspaceIdOf(ctx);

        const release = await this.slots.acquire(this.queueWaitSec * 1000);
        try {
            const report = await this.engine.recalc(workspaceId, name);
            const content = await this.storage.read(workspaceId, name);
            workspace.resize(name, content.length);
            const hash = createHash('sha256').update(content).digest('hex');
            this.registries.forRun(ctx).record(name.value, hash, report);
            return report;
        } finally {
            release();
        }
    }
}
