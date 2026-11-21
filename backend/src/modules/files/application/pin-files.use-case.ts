import { Injectable } from '@nestjs/common';
import { FileAlreadyPinnedError, FileGoneError, FileKindNotPinnableError } from '../domain/errors';
import { FilesClockPort } from '../domain/ports/clock.port';
import { StoredFileRepositoryPort } from '../domain/ports/stored-file-repository.port';
import type { StoredFile } from '../domain/stored-file';
import { assertOwned } from './find-owned-file';
import { type StoredFileView, toStoredFileView } from './stored-file-view';

export interface PinFilesInput {
    ownerId: string;
    fileIds: readonly string[];
}

/**
 * Закрепляет файлы за сущностью. Работает в транзакции вызывающего: собственную не открывает,
 * чтобы закрепление и сохранение сущности откатывались вместе. Сначала проверка всех файлов,
 * потом сохранение: при первой ошибке не сохраняется ни один.
 */
@Injectable()
export class PinFilesUseCase {
    constructor(
        private readonly files: StoredFileRepositoryPort,
        private readonly clock: FilesClockPort,
    ) {}

    async execute({ ownerId, fileIds }: PinFilesInput): Promise<StoredFileView[]> {
        const now = this.clock.now();
        const locked: StoredFile[] = [];
        for (const fileId of fileIds) {
            const file = assertOwned(await this.files.findByIdForUpdate(fileId), ownerId, fileId);
            if (file.isDeleted()) throw new FileGoneError(file.id);
            if (file.kind === 'recording') throw new FileKindNotPinnableError(file.kind);
            if (file.isPinned) throw new FileAlreadyPinnedError(file.id);
            locked.push(file);
        }
        for (const file of locked) {
            file.pin(now);
            await this.files.save(file);
        }
        return locked.map(toStoredFileView);
    }
}
