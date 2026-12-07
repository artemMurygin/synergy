import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { ConversionTarget } from '../domain/conversion-target';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import type { ExecutionSlots } from '../domain/execution-slots';
import type { OfficeEnginePort } from '../domain/ports/office-engine.port';
import type { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import type { WorkspaceFactory } from './workspace-factory';

export interface ConvertedFile {
    name: string;
    sizeBytes: number;
}

/** Конвертация документа в новый файл рабочей папки; исходник не меняется. */
@Injectable()
export class ConvertFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly engine: OfficeEnginePort,
        private readonly slots: ExecutionSlots,
        private readonly queueWaitSec: number,
    ) {}

    async execute(ctx: AgentRunContext, file: string, target: string): Promise<ConvertedFile> {
        const source = WorkspaceFileName.of(file);
        const dot = source.value.lastIndexOf('.');
        const conversion = ConversionTarget.for(dot < 0 ? '' : source.value.slice(dot + 1), target);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(source)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        }
        const base = source.value.slice(0, dot);
        const outName = workspace.freeName(WorkspaceFileName.of(`${base}.${conversion.target}`));
        const workspaceId = this.factory.workspaceIdOf(ctx);

        const release = await this.slots.acquire(this.queueWaitSec * 1000);
        try {
            await this.engine.convert(workspaceId, source, conversion, outName);
            const sizeBytes = (await this.storage.read(workspaceId, outName)).length;
            try {
                workspace.reserve(outName, sizeBytes);
            } catch (error) {
                await this.storage.remove(workspaceId, outName);
                throw error;
            }
            return { name: outName.value, sizeBytes };
        } finally {
            release();
        }
    }
}
