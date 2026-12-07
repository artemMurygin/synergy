import { Readable } from 'node:stream';
import { vi } from 'vitest';
import {
    ChatFilesPort,
    type ChatFileRef,
    type OpenedChatFile,
} from '../../domain/ports/chat-files.port';

export { InMemoryFileStorage } from '../../application/test-doubles';

export interface FakeChatFile extends ChatFileRef {
    ownerId: string;
    content: string;
    /** true: `open` вернёт null (содержимого нет). */
    missingContent?: boolean;
}

/** Двойник `ChatFilesPort` поверх списка файлов. */
export class FakeChatFiles extends ChatFilesPort {
    constructor(readonly files: FakeChatFile[] = []) {
        super();
    }

    findOwned = vi.fn((ownerId: string, fileIds: string[]): Promise<ChatFileRef[]> =>
        Promise.resolve(
            this.files
                .filter((f) => f.ownerId === ownerId && fileIds.includes(f.fileId))
                .map(({ fileId, name, mediaType, sizeBytes, status }) => ({
                    fileId,
                    name,
                    mediaType,
                    sizeBytes,
                    status,
                })),
        ),
    );

    open = vi.fn((fileId: string): Promise<OpenedChatFile | null> => {
        const file = this.files.find((f) => f.fileId === fileId);
        if (file === undefined || file.missingContent === true) return Promise.resolve(null);
        return Promise.resolve({
            stream: Readable.from([Buffer.from(file.content)]),
            contentType: file.mediaType,
            sizeBytes: file.sizeBytes,
        });
    });
}
