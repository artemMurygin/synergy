import { Injectable } from '@nestjs/common';
import { CreateDownloadLinkForProcessingUseCase } from '../../../files/application/create-download-link-for-processing.use-case';
import { DeletePinnedFileUseCase } from '../../../files/application/delete-pinned-file.use-case';
import { FileNotFoundError } from '../../../files/application/errors';
import { PinFilesUseCase } from '../../../files/application/pin-files.use-case';
import {
    FileAlreadyPinnedError,
    FileGoneError,
    FileKindNotPinnableError,
} from '../../../files/domain/errors';
import {
    RequestAttachmentGoneError,
    RequestAttachmentInUseError,
    RequestAttachmentKindNotAllowedError,
    RequestAttachmentNotFoundError,
} from '../../domain/errors';
import {
    RequestAttachmentFilesPort,
    type AttachmentDownloadLink,
} from '../../domain/ports/request-attachment-files.port';

/**
 * Адаптер порта вложений заявки поверх контракта `files`: закрепление, ссылка и удаление
 * закреплённых файлов; ошибки `files` становятся ошибками портала.
 * `DownloadLinksUnavailableError` не переводится: он остаётся 503.
 */
@Injectable()
export class RequestAttachmentFiles extends RequestAttachmentFilesPort {
    constructor(
        private readonly pinFiles: PinFilesUseCase,
        private readonly deletePinnedFile: DeletePinnedFileUseCase,
        private readonly createLink: CreateDownloadLinkForProcessingUseCase,
    ) {
        super();
    }

    async pin(ownerId: string, fileIds: readonly string[]): Promise<void> {
        try {
            await this.pinFiles.execute({ ownerId, fileIds });
        } catch (error) {
            throw translate(error);
        }
    }

    async createDownloadLink(fileId: string): Promise<AttachmentDownloadLink> {
        try {
            const { url, expiresAt } = await this.createLink.execute({ fileId });
            return { url, expiresAt };
        } catch (error) {
            throw translate(error);
        }
    }

    async delete(ownerId: string, fileId: string): Promise<void> {
        try {
            await this.deletePinnedFile.execute({ ownerId, fileId });
        } catch (error) {
            throw translate(error);
        }
    }
}

/** Каждая переведённая ошибка называет ровно один виновный файл. */
function translate(error: unknown): unknown {
    if (error instanceof FileNotFoundError) return new RequestAttachmentNotFoundError(error.fileId);
    if (error instanceof FileGoneError) return new RequestAttachmentGoneError(error.fileId);
    if (error instanceof FileKindNotPinnableError) {
        return new RequestAttachmentKindNotAllowedError(error.fileId);
    }
    if (error instanceof FileAlreadyPinnedError) {
        return new RequestAttachmentInUseError(error.fileId);
    }
    return error;
}
