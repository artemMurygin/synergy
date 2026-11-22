import { Injectable } from '@nestjs/common';
import { FileGoneError } from '../domain/errors';
import { DownloadTokenPort } from '../domain/ports/download-token.port';
import { FilesSettingsPort } from '../domain/ports/files-settings.port';
import { StoredFileRepositoryPort } from '../domain/ports/stored-file-repository.port';
import { buildDownloadLink, type DownloadLink } from './download-link';
import { FileNotFoundError } from './errors';

/**
 * Ссылка для модуля-владельца сущности, без проверки владельца файла: права проверяет он сам.
 * Только для закреплённого файла; незакреплённый неотличим от несуществующего.
 */
@Injectable()
export class CreateDownloadLinkForProcessingUseCase {
    constructor(
        private readonly files: StoredFileRepositoryPort,
        private readonly tokens: DownloadTokenPort,
        private readonly settings: FilesSettingsPort,
    ) {}

    async execute({ fileId }: { fileId: string }): Promise<DownloadLink> {
        const file = await this.files.findById(fileId);
        if (file === null) throw new FileNotFoundError(fileId);
        if (file.isDeleted()) {
            // Удалённый файл остаётся закреплённым в строке, но isPinned у него false.
            if (file.retention.pinnedAt === null) throw new FileNotFoundError(fileId);
            throw new FileGoneError(fileId);
        }
        if (!file.isPinned) throw new FileNotFoundError(fileId);
        return buildDownloadLink(this.tokens, file.id, this.settings.downloadLinkTtlSec);
    }
}
