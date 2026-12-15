import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { DocBlock, type DocBlockInput } from '../domain/doc-block';
import { DocxEditOperation, type DocxEditOperationInput } from '../domain/docx-edit-operation';
import type { EditOutcome } from '../domain/edit-outcome';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WordDocumentPort, type DocReadResult } from '../domain/ports/word-document.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

/** Чтение, создание и точечная правка docx в рабочей папке запуска с учётом лимитов папки. */
@Injectable()
export class DocxUseCases {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly word: WordDocumentPort,
        private readonly ledgers: VerificationLedgers,
    ) {}

    async read(input: {
        ctx: AgentRunContext;
        name: string;
        /** Индекс блока, с которого продолжить (из `nextOffset` прошлого ответа). */
        offset?: number;
    }): Promise<DocReadResult> {
        const offset = input.offset ?? 0;
        if (!Number.isInteger(offset) || offset < 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'offset должен быть целым ≥ 0',
            );
        }
        const name = WorkspaceFileName.of(input.name);
        const workspace = this.factory.forRun(input.ctx);
        if (!workspace.has(name)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${name.value}» не найден в рабочей папке`,
            );
        }
        const data = await this.storage.read(this.factory.workspaceIdOf(input.ctx), name);
        return this.word.read(data, offset);
    }

    async create(input: {
        ctx: AgentRunContext;
        name: string;
        blocks: readonly DocBlockInput[];
    }): Promise<WorkspaceFileEntry> {
        const name = WorkspaceFileName.of(input.name);
        if (!name.value.toLowerCase().endsWith('.docx')) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Имя файла должно оканчиваться на .docx',
            );
        }
        if (input.blocks.length === 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Документ должен содержать хотя бы один блок',
            );
        }
        this.ledgers.for(input.ctx).assertEditable(name.value);
        const blocks = input.blocks.map((block) => DocBlock.of(block));
        const data = await this.word.create(blocks);

        const workspace = this.factory.forRun(input.ctx);
        const workspaceId = this.factory.workspaceIdOf(input.ctx);
        // Место резервируется до записи; при сбое записи учёт возвращается к прежнему.
        const previousSize = workspace.has(name) ? workspace.sizeOf(name) : undefined;
        if (previousSize === undefined) workspace.reserve(name, data.length);
        else workspace.resize(name, data.length);
        try {
            await this.storage.write(workspaceId, name, data);
        } catch (error) {
            if (previousSize === undefined) workspace.release(name);
            else workspace.resize(name, previousSize);
            throw error;
        }
        return { name: name.value, sizeBytes: data.length };
    }

    /**
     * Точечная правка пачкой операций: файл меняется на месте целиком или не меняется совсем.
     * После исчерпания кругов проверки правка запрещена.
     */
    async edit(input: {
        ctx: AgentRunContext;
        name: string;
        operations: readonly DocxEditOperationInput[];
    }): Promise<EditOutcome> {
        const operations = DocxEditOperation.all(input.operations);
        const name = WorkspaceFileName.of(input.name);
        this.ledgers.for(input.ctx).assertEditable(name.value);
        const workspace = this.factory.forRun(input.ctx);
        if (!workspace.has(name)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${name.value}» не найден в рабочей папке`,
            );
        }
        const workspaceId = this.factory.workspaceIdOf(input.ctx);
        const edited = await this.word.edit({
            file: await this.storage.read(workspaceId, name),
            operations,
        });

        // Учёт размера обновляется до записи; при сбое записи возвращается к прежнему.
        const previousSize = workspace.sizeOf(name);
        workspace.resize(name, edited.file.length);
        try {
            await this.storage.write(workspaceId, name, edited.file);
        } catch (error) {
            workspace.resize(name, previousSize);
            throw error;
        }
        return edited.outcome;
    }
}
