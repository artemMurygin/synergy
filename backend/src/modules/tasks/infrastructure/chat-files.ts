import { Injectable } from '@nestjs/common';
import { FileNotFoundError } from '../../files/application/errors';
import { FindOwnedFilesUseCase } from '../../files/application/find-owned-files.use-case';
import { GetFileUseCase } from '../../files/application/get-file.use-case';
import { OpenFileForProcessingUseCase } from '../../files/application/open-file-for-processing.use-case';
import type { StoredFileView } from '../../files/application/stored-file-view';
import { FileGoneError } from '../../files/domain/errors';
import {
    ChatFilesPort,
    type ChatFileRef,
    type OpenedChatFile,
} from '../domain/ports/chat-files.port';

function toRef(view: StoredFileView, status: ChatFileRef['status']): ChatFileRef {
    return {
        fileId: view.id,
        name: view.name,
        mediaType: view.mediaType,
        sizeBytes: view.sizeBytes,
        status,
    };
}

/**
 * Адаптер над модулем `files`. `FindOwnedFilesUseCase` бросает на первом же чужом или
 * удалённом файле, поэтому файлы проверяются по одному: чужой и несуществующий
 * пропускаются, удалённый по сроку отдаётся со статусом `expired` (метаданные через GetFile).
 */
@Injectable()
export class ChatFiles extends ChatFilesPort {
    constructor(
        private readonly findOwnedFiles: FindOwnedFilesUseCase,
        private readonly getFile: GetFileUseCase,
        private readonly openFile: OpenFileForProcessingUseCase,
    ) {
        super();
    }

    async findOwned(ownerId: string, fileIds: string[]): Promise<ChatFileRef[]> {
        const refs: ChatFileRef[] = [];
        for (const fileId of new Set(fileIds)) {
            const ref = await this.findOne(ownerId, fileId);
            if (ref !== null) refs.push(ref);
        }
        return refs;
    }

    open(fileId: string): Promise<OpenedChatFile | null> {
        return this.openFile.execute(fileId);
    }

    private async findOne(ownerId: string, fileId: string): Promise<ChatFileRef | null> {
        try {
            const [view] = await this.findOwnedFiles.execute({ ownerId, fileIds: [fileId] });
            return view === undefined ? null : toRef(view, 'active');
        } catch (error: unknown) {
            if (error instanceof FileNotFoundError) return null;
            if (error instanceof FileGoneError) {
                try {
                    return toRef(await this.getFile.execute({ ownerId, fileId }), 'expired');
                } catch (inner: unknown) {
                    if (inner instanceof FileNotFoundError) return null;
                    throw inner;
                }
            }
            throw error;
        }
    }
}
