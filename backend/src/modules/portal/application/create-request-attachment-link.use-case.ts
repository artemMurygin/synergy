import { Injectable } from '@nestjs/common';
import { RequestAttachmentNotFoundError, RequestNotFoundError } from '../domain/errors';
import {
    RequestAttachmentFilesPort,
    type AttachmentDownloadLink,
} from '../domain/ports/request-attachment-files.port';
import { RequestQuery } from '../domain/ports/request-query.port';
import { RequestAccessPolicy } from '../domain/request-access-policy';

export interface CreateRequestAttachmentLinkInput {
    actorId: string;
    roles: readonly string[];
    requestId: string;
    fileId: string;
}

@Injectable()
export class CreateRequestAttachmentLinkUseCase {
    constructor(
        private readonly query: RequestQuery,
        private readonly attachmentFiles: RequestAttachmentFilesPort,
    ) {}

    /**
     * Ссылка на скачивание вложения: автор или `developer`. Чужая или несуществующая заявка -
     * 404; файл не из этой заявки - 404. Удалённый файл (410) и отсутствие секрета (503)
     * приходят из порта.
     */
    async execute(input: CreateRequestAttachmentLinkInput): Promise<AttachmentDownloadLink> {
        const view = await this.query.findView(input.requestId);
        if (view === null) throw new RequestNotFoundError(input.requestId);
        const allowed = RequestAccessPolicy.canView(view, {
            id: input.actorId,
            roles: input.roles,
        });
        if (!allowed) throw new RequestNotFoundError(input.requestId);
        if (!view.attachments.some((attachment) => attachment.fileId === input.fileId)) {
            throw new RequestAttachmentNotFoundError(input.fileId);
        }
        return this.attachmentFiles.createDownloadLink(input.fileId);
    }
}
