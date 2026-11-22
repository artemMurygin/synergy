import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { RequestAttachmentNotFoundError, RequestNotFoundError } from '../domain/errors';
import { RequestAttachmentFilesPort } from '../domain/ports/request-attachment-files.port';
import { RequestRepository } from '../domain/ports/request-repository.port';
import { RequestAccessPolicy } from '../domain/request-access-policy';

export interface DeleteRequestAttachmentInput {
    actorId: string;
    roles: readonly string[];
    requestId: string;
    fileId: string;
}

@Injectable()
export class DeleteRequestAttachmentUseCase {
    constructor(
        private readonly requests: RequestRepository,
        private readonly attachmentFiles: RequestAttachmentFilesPort,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    /**
     * Автор удаляет своё вложение в любом статусе заявки. Нет заявки или доступа - 404;
     * не автор - 403; файла нет среди вложений (в том числе повторно) - 404. Связь уже удалена
     * параллельным запросом (0 строк) - тоже 404. Связь и запись файла удаляются в одной
     * транзакции; объект в хранилище удаляется после её коммита.
     */
    async execute(input: DeleteRequestAttachmentInput): Promise<void> {
        const request = await this.requests.findById(input.requestId);
        if (request === null) throw new RequestNotFoundError(input.requestId);
        const allowed = RequestAccessPolicy.canView(
            { authorId: request.authorId },
            { id: input.actorId, roles: input.roles },
        );
        if (!allowed) throw new RequestNotFoundError(input.requestId);
        request.removeAttachment(input.actorId, input.fileId);
        await this.transactions.run(async () => {
            const removed = await this.requests.removeAttachment(input.requestId, input.fileId);
            if (!removed) throw new RequestAttachmentNotFoundError(input.fileId);
            await this.attachmentFiles.delete(request.authorId, input.fileId);
        });
    }
}
