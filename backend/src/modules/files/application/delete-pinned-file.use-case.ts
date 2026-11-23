import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { FilesClockPort } from '../domain/ports/clock.port';
import { ObjectStoragePort } from '../domain/ports/object-storage.port';
import { StoredFileRepositoryPort } from '../domain/ports/stored-file-repository.port';
import { FileNotFoundError } from './errors';
import type { FileOfOwnerInput } from './get-file.use-case';

/**
 * Удаление закреплённого файла по команде сущности-владельца (как DeleteFileUseCase, но viaEntity).
 * Работает в транзакции вызывающего; объект в хранилище удаляется только после её коммита:
 * при откате (в том числе внешней транзакции сущности) объект остаётся. Сбой хранилища после
 * коммита логируется, запись уже `deleted`.
 */
@Injectable()
export class DeletePinnedFileUseCase {
    constructor(
        private readonly files: StoredFileRepositoryPort,
        private readonly storage: ObjectStoragePort,
        private readonly clock: FilesClockPort,
        private readonly transactions: TransactionRunnerPort,
        private readonly events: DomainEventPublisherPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(DeletePinnedFileUseCase.name);
    }

    async execute({ ownerId, fileId }: FileOfOwnerInput): Promise<void> {
        await this.transactions.run(async () => {
            const file = await this.files.findByIdForUpdate(fileId);
            if (file?.ownerId !== ownerId || file.retention.pinnedAt === null) {
                throw new FileNotFoundError(fileId);
            }
            if (file.isDeleted()) return;
            file.markDeleted(this.clock.now(), 'owner', { viaEntity: true });
            await this.files.save(file);
            await this.events.publish(file.pullDomainEvents());
            const { storageKey } = file;
            this.transactions.afterCommit(() => {
                this.storage.delete(storageKey).catch((error: unknown) => {
                    this.logger.error({ fileId, err: error }, 'Pinned file object delete failed');
                });
            });
        });
    }
}
