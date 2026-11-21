import { Injectable } from '@nestjs/common';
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
 * чтобы закрепление и сохранение сущности откатывались вместе. Строки блокируются в порядке
 * id (не в порядке клиента), чтобы параллельные закрепления не взаимоблокировались. Сначала
 * все файлы закрепляются в памяти (правила — в `StoredFile.pin`), потом сохраняются: при
 * первой ошибке не сохраняется ни один. Ответ — в порядке входа.
 */
@Injectable()
export class PinFilesUseCase {
    constructor(
        private readonly files: StoredFileRepositoryPort,
        private readonly clock: FilesClockPort,
    ) {}

    async execute({ ownerId, fileIds }: PinFilesInput): Promise<StoredFileView[]> {
        const now = this.clock.now();
        const order = fileIds
            .map((fileId, index) => ({ fileId, index }))
            .sort((left, right) => compareIds(left.fileId, right.fileId));
        const locked = new Array<StoredFile>(fileIds.length);
        for (const { fileId, index } of order) {
            locked[index] = assertOwned(
                await this.files.findByIdForUpdate(fileId),
                ownerId,
                fileId,
            );
        }
        for (const file of locked) file.pin(now);
        for (const file of locked) await this.files.save(file);
        return locked.map(toStoredFileView);
    }
}

function compareIds(left: string, right: string): number {
    if (left === right) return 0;
    return left < right ? -1 : 1;
}
