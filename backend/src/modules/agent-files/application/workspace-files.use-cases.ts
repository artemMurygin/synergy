import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { ChunkRequest, type Chunk } from '../domain/chunk';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import { OfficeFileKind } from '../domain/verification/office-file-kind';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface WorkspaceFileInfo extends WorkspaceFileEntry {
    /** Расширение в нижнем регистре или `file`. */
    kind: string;
}

const BINARY_PROBE_BYTES = 8000;

/** Файловые операции в рабочей папке запуска: list, readText, writeText, delete, rename. */
@Injectable()
export class WorkspaceFilesUseCases {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly ledgers: VerificationLedgers,
    ) {}

    list({ ctx }: { ctx: AgentRunContext }): Promise<WorkspaceFileInfo[]> {
        const entries = this.factory.forRun(ctx).list();
        return Promise.resolve(entries.map((entry) => ({ ...entry, kind: kindOf(entry.name) })));
    }

    async readText(input: {
        ctx: AgentRunContext;
        name: string;
        offset?: number;
        length?: number;
    }): Promise<Chunk> {
        const request = ChunkRequest.of(input);
        const name = WorkspaceFileName.of(input.name);
        const workspace = this.factory.forRun(input.ctx);
        this.requireFile(workspace.has(name), name);

        const data = await this.storage.read(this.factory.workspaceIdOf(input.ctx), name);
        if (data.subarray(0, BINARY_PROBE_BYTES).includes(0)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.BinaryFile,
                `Файл «${name.value}» двоичный и не читается как текст`,
            );
        }
        return request.slice(data.toString('utf8'));
    }

    async writeText(input: {
        ctx: AgentRunContext;
        name: string;
        content: string;
    }): Promise<WorkspaceFileEntry> {
        const name = WorkspaceFileName.of(input.name);
        this.ledgers.for(input.ctx).assertEditable(name.value);
        const data = Buffer.from(input.content, 'utf8');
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

    async delete(input: { ctx: AgentRunContext; name: string }): Promise<void> {
        const name = WorkspaceFileName.of(input.name);
        const workspace = this.factory.forRun(input.ctx);
        this.requireFile(workspace.has(name), name);

        await this.storage.remove(this.factory.workspaceIdOf(input.ctx), name);
        workspace.release(name);
        this.ledgers.for(input.ctx).forget(name.value);
    }

    async rename(input: {
        ctx: AgentRunContext;
        name: string;
        newName: string;
    }): Promise<WorkspaceFileEntry> {
        const from = WorkspaceFileName.of(input.name);
        const to = WorkspaceFileName.of(input.newName);
        // Смена расширения офисного файла увела бы его из-под шлюза проверки при публикации.
        if (OfficeFileKind.fromFileName(from.value) !== OfficeFileKind.fromFileName(to.value)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Нельзя менять тип файла xlsx/docx/pptx при переименовании: расширение должно остаться прежним',
            );
        }
        const workspace = this.factory.forRun(input.ctx);

        workspace.rename(from, to);
        try {
            await this.storage.rename(this.factory.workspaceIdOf(input.ctx), from, to);
        } catch (error) {
            workspace.rename(to, from);
            throw error;
        }
        this.ledgers.for(input.ctx).rename(from.value, to.value);
        return { name: to.value, sizeBytes: workspace.sizeOf(to) };
    }

    private requireFile(exists: boolean, name: WorkspaceFileName): void {
        if (exists) return;
        throw new WorkspaceError(
            WorkspaceErrorCode.NotFound,
            `Файл «${name.value}» не найден в рабочей папке`,
        );
    }
}

function kindOf(name: string): string {
    const dot = name.lastIndexOf('.');
    if (dot <= 0 || dot === name.length - 1) return 'file';
    return name.slice(dot + 1).toLowerCase();
}
