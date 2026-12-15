import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { UserFilesPort } from '../domain/ports/user-files.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import { ContentHash } from '../domain/verification/content-hash';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface ImportFileInput {
    ctx: AgentRunContext;
    fileId: string;
}

/**
 * Копирует вложение пользователя в рабочую папку под безопасным именем (при совпадении имён
 * добавляется суффикс) и запоминает его хэш в журнале проверки. Исходный файл в хранилище не меняется; владелец берётся из ctx.
 */
@Injectable()
export class ImportFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly userFiles: UserFilesPort,
        private readonly ledgers: VerificationLedgers,
    ) {}

    async execute({ ctx, fileId }: ImportFileInput): Promise<WorkspaceFileEntry> {
        const found = await this.userFiles.findOwned(ctx.userId, fileId);
        // Чужой и несуществующий файл неразличимы.
        if (found.status === 'not_found') throw fileNotFound();
        if (found.status === 'expired') {
            throw new WorkspaceError(WorkspaceErrorCode.Expired, 'срок хранения истёк');
        }

        const { file } = found;
        if (file.kind === 'recording') {
            throw new WorkspaceError(
                WorkspaceErrorCode.UnsupportedKind,
                'Записи нельзя копировать в рабочую папку: поддерживаются документы и изображения',
            );
        }

        const workspace = this.factory.forRun(ctx);
        const workspaceId = this.factory.workspaceIdOf(ctx);
        const name = workspace.freeName(WorkspaceFileName.sanitize(file.name));
        workspace.reserve(name, file.sizeBytes);
        try {
            const content = await this.userFiles.open(file.id);
            if (content === null) throw fileNotFound();
            if (content.length !== file.sizeBytes) {
                workspace.resize(name, content.length);
            }
            await this.storage.write(workspaceId, name, content);
            // Неизменённое вложение публикуется без проверки, пока его содержимое не изменилось.
            this.ledgers
                .for(ctx)
                .recordImport({ fileName: name.value, hash: ContentHash.of(content) });
            return { name: name.value, sizeBytes: content.length };
        } catch (error) {
            if (workspace.has(name)) workspace.release(name);
            throw error;
        }
    }
}

function fileNotFound(): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
}
