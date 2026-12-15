import { Inject, Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import type { EditOutcome } from '../domain/edit-outcome';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { PresentationPort } from '../domain/ports/presentation.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import {
    PptxEditOperation,
    type PptxEditOperationInput,
} from '../domain/presentation/pptx-edit-operation';
import type { PresentationText } from '../domain/presentation/presentation-text';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface PresentationSettings {
    /** Лимит текста в одном ответе `pptx_read`. */
    readonly readMaxChars: number;
}

export const PRESENTATION_SETTINGS = Symbol('PRESENTATION_SETTINGS');

/**
 * Чтение и точечная правка pptx в рабочей папке запуска. Файл читает и правит `PresentationPort`.
 */
@Injectable()
export class PresentationUseCases {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly presentation: PresentationPort,
        private readonly ledgers: VerificationLedgers,
        @Inject(PRESENTATION_SETTINGS) private readonly settings: PresentationSettings,
    ) {}

    async read(
        ctx: AgentRunContext,
        input: { name: string; fromSlide?: number },
    ): Promise<PresentationText> {
        const name = pptxName(input.name);
        const file = await this.load(ctx, name);
        return this.presentation.read({
            file,
            fromSlide: input.fromSlide ?? 1,
            maxChars: this.settings.readMaxChars,
        });
    }

    /** Точечная правка пачкой: файл меняется на месте целиком или не меняется совсем. */
    async edit(
        ctx: AgentRunContext,
        input: { name: string; operations: readonly PptxEditOperationInput[] },
    ): Promise<EditOutcome> {
        const operations = PptxEditOperation.all(input.operations);
        const name = pptxName(input.name);
        this.ledgers.for(ctx).assertEditable(name.value);
        const edited = await this.presentation.edit({
            file: await this.load(ctx, name),
            operations,
        });
        await this.save(ctx, name, edited.file);
        return edited.outcome;
    }

    private async load(ctx: AgentRunContext, name: WorkspaceFileName): Promise<Buffer> {
        if (!this.factory.forRun(ctx).has(name)) throw notFound(name);
        return this.storage.read(this.factory.workspaceIdOf(ctx), name);
    }

    /** Записывает файл с учётом лимитов папки; при сбое записи учёт возвращается к прежнему. */
    private async save(ctx: AgentRunContext, name: WorkspaceFileName, data: Buffer): Promise<void> {
        const workspace = this.factory.forRun(ctx);
        const previousSize = workspace.has(name) ? workspace.sizeOf(name) : undefined;
        if (previousSize === undefined) workspace.reserve(name, data.length);
        else workspace.resize(name, data.length);
        try {
            await this.storage.write(this.factory.workspaceIdOf(ctx), name, data);
        } catch (error) {
            if (previousSize === undefined) workspace.release(name);
            else workspace.resize(name, previousSize);
            throw error;
        }
    }
}

function pptxName(raw: string): WorkspaceFileName {
    const name = WorkspaceFileName.of(raw);
    if (!name.value.toLowerCase().endsWith('.pptx')) {
        throw new WorkspaceError(
            WorkspaceErrorCode.NotPptx,
            `Ожидался pptx, а файл «${name.value}» имеет другое расширение`,
        );
    }
    return name;
}

function notFound(name: WorkspaceFileName): WorkspaceError {
    return new WorkspaceError(
        WorkspaceErrorCode.NotFound,
        `Файл «${name.value}» не найден в рабочей папке`,
    );
}
