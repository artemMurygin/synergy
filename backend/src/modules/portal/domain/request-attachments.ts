import { InvalidRequestAttachmentsError } from './errors';

export const MAX_REQUEST_ATTACHMENTS = 10;

/** Вложения заявки: до 10 файлов без повторов, порядок сохраняется. */
export class RequestAttachments {
    private constructor(readonly fileIds: readonly string[]) {}

    static of(fileIds: readonly string[]): RequestAttachments {
        if (fileIds.length > MAX_REQUEST_ATTACHMENTS) {
            throw new InvalidRequestAttachmentsError(
                `Request has more than ${String(MAX_REQUEST_ATTACHMENTS)} attachments`,
            );
        }
        if (new Set(fileIds).size !== fileIds.length) {
            throw new InvalidRequestAttachmentsError('Request attachments must be unique');
        }
        return new RequestAttachments([...fileIds]);
    }

    static empty(): RequestAttachments {
        return new RequestAttachments([]);
    }

    includes(fileId: string): boolean {
        return this.fileIds.includes(fileId);
    }

    without(fileId: string): RequestAttachments {
        return new RequestAttachments(this.fileIds.filter((id) => id !== fileId));
    }
}
