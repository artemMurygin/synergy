import { Injectable } from '@nestjs/common';
import { FileNotFoundError } from '../../files/application/errors';
import { FindOwnedFilesUseCase } from '../../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../../files/application/open-file-for-processing.use-case';
import type { StoredFileView } from '../../files/application/stored-file-view';
import { StoreGeneratedFileUseCase } from '../../files/application/store-generated-file.use-case';
import { FileGoneError } from '../../files/domain/errors';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../domain/ports/user-files.port';

/** Доступ специалиста к файлам пользователя через use case'ы модуля files. */
@Injectable()
export class UserFilesAdapter extends UserFilesPort {
    constructor(
        private readonly findOwnedFiles: FindOwnedFilesUseCase,
        private readonly openForProcessing: OpenFileForProcessingUseCase,
        private readonly storeGenerated: StoreGeneratedFileUseCase,
    ) {
        super();
    }

    async findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult> {
        try {
            const view = (await this.findOwnedFiles.execute({ ownerId, fileIds: [fileId] })).at(0);
            if (view === undefined) return { status: 'not_found' };
            return { status: 'found', file: toRef(view) };
        } catch (error) {
            // Чужой и несуществующий файл неразличимы.
            if (error instanceof FileNotFoundError) return { status: 'not_found' };
            if (error instanceof FileGoneError) return { status: 'expired' };
            throw error;
        }
    }

    async open(fileId: string): Promise<Buffer | null> {
        const file = await this.openForProcessing.execute(fileId);
        if (file === null) return null;
        const chunks: Buffer[] = [];
        for await (const chunk of file.stream) {
            chunks.push(toBuffer(chunk));
        }
        return Buffer.concat(chunks);
    }

    async saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        return toRef(await this.storeGenerated.execute(input));
    }
}

function toRef(view: StoredFileView): UserFileRef {
    return {
        id: view.id,
        name: view.name,
        mediaType: view.mediaType,
        kind: view.kind,
        sizeBytes: view.sizeBytes,
    };
}

function toBuffer(chunk: unknown): Buffer {
    if (Buffer.isBuffer(chunk)) return chunk;
    if (chunk instanceof Uint8Array || typeof chunk === 'string') return Buffer.from(chunk);
    throw new TypeError('Unsupported chunk type in the file stream');
}
