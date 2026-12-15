import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { InvalidRemoteSpecError, WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { ChatBinding } from '../../domain/google/chat-binding';
import type { DocumentTemplate } from '../../domain/google/document-template';
import { TemplateCatalog } from '../../domain/google/document-template';
import type { GoogleFile } from '../../domain/google/google-file';
import { GoogleFileKind } from '../../domain/google/google-file-kind';
import { RemoteFileId } from '../../domain/google/remote-file-id';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { UserFilesPort } from '../../domain/ports/user-files.port';
import { VerificationLedgers } from './verification-ledgers';

const IMPORTABLE: Partial<Record<string, GoogleFileKind>> = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'spreadsheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'presentation',
};

/** Общие операции над Google-файлами чата: список, импорт вложения, шаблоны, проверка привязки. */
@Injectable()
export class GoogleFilesUseCases {
    constructor(
        private readonly drive: GoogleDrivePort,
        private readonly userFiles: UserFilesPort,
        private readonly catalog: TemplateCatalog,
        private readonly ledgers: VerificationLedgers,
    ) {}

    /** Только файлы текущего чата. */
    async list(ctx: AgentRunContext): Promise<GoogleFile[]> {
        const files = await this.drive.listBound(ctx.threadId);
        return files.filter((file) => file.binding?.threadId === ctx.threadId);
    }

    /** Вложение пользователя (docx/xlsx/pptx) -> Google-файл, привязанный к чату. */
    async importAttachment(ctx: AgentRunContext, fileId: string): Promise<GoogleFile> {
        const found = await this.userFiles.findOwned(ctx.userId, fileId);
        if (found.status === 'not_found')
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        if (found.status === 'expired')
            throw new WorkspaceError(WorkspaceErrorCode.Expired, 'срок хранения истёк');
        const { file } = found;
        const kind = IMPORTABLE[file.mediaType];
        if (kind === undefined)
            throw new InvalidRemoteSpecError(
                `Файл «${file.name}» нельзя импортировать в Google: поддерживаются docx, xlsx, pptx`,
            );
        const content = await this.userFiles.open(file.id);
        if (content === null)
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        return this.drive.createFromContent({
            title: file.name.replace(/\.[^./\\]+$/, '') || file.name,
            kind,
            content,
            contentMime: GoogleFileKind.importMime(kind),
            binding: ChatBinding.of({ threadId: ctx.threadId, userId: ctx.userId, kind }),
        });
    }

    templates(kind?: GoogleFileKind): DocumentTemplate[] {
        return this.catalog.list(kind);
    }

    /** Файл должен быть создан в этом чате; иначе `ForeignRemoteDocumentError`. */
    async load(ctx: AgentRunContext, id: string): Promise<GoogleFile> {
        const file = await this.drive.get(RemoteFileId.of(id));
        file.assertBoundTo(ctx.threadId);
        return file;
    }

    /** `load` + проверка вида файла. */
    async loadOfKind(ctx: AgentRunContext, id: string, kind: GoogleFileKind): Promise<GoogleFile> {
        const file = await this.load(ctx, id);
        if (file.kind !== kind)
            throw new InvalidRemoteSpecError(
                `Файл ${id} — ${file.kind}, а операция требует ${kind}`,
            );
        return file;
    }

    /** `loadOfKind` + запрет правок после исчерпания кругов проверки этого файла в запуске. */
    async loadForEdit(ctx: AgentRunContext, id: string, kind: GoogleFileKind): Promise<GoogleFile> {
        const file = await this.loadOfKind(ctx, id, kind);
        this.ledgers.for(ctx).assertEditable(file.id);
        return file;
    }
}
