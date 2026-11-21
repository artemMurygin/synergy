import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { FilesClockPort } from '../domain/ports/clock.port';
import { ObjectStoragePort } from '../domain/ports/object-storage.port';
import { StoredFileRepositoryPort } from '../domain/ports/stored-file-repository.port';
import { FileNotFoundError } from './errors';
import type { FileOfOwnerInput } from './get-file.use-case';

/** Удаление закреплённого файла по команде сущности-владельца (как DeleteFileUseCase, но viaEntity). */
@Injectable()
export class DeletePinnedFileUseCase {
    constructor(
        private readonly files: StoredFileRepositoryPort,
        private readonly storage: ObjectStoragePort,
        private readonly clock: FilesClockPort,
        private readonly transactions: TransactionRunnerPort,
        private readonly events: DomainEventPublisherPort,
    ) {}

    async execute({ ownerId, fileId }: FileOfOwnerInput): Promise<void> {
        await this.transactions.run(async () => {
            const file = await this.files.findByIdForUpdate(fileId);
            if (file?.ownerId !== ownerId || file.retention.pinnedAt === null) {
                throw new FileNotFoundError(fileId);
            }
            if (file.isDeleted()) return;
            await this.storage.delete(file.storageKey);
            file.markDeleted(this.clock.now(), 'owner', { viaEntity: true });
            await this.files.save(file);
            await this.events.publish(file.pullDomainEvents());
        });
    }
}
