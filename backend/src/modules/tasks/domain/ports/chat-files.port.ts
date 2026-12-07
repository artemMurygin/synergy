import type { Readable } from 'node:stream';

export interface ChatFileRef {
    fileId: string;
    name: string;
    mediaType: string;
    sizeBytes: number;
    status: 'active' | 'expired';
}

export interface OpenedChatFile {
    stream: Readable;
    contentType: string;
    sizeBytes: number;
}

/** Файлы чата пользователя (модуль files): проверка владельца и чтение содержимого. */
export abstract class ChatFilesPort {
    /** Файлы, принадлежащие `ownerId`; чужие и несуществующие не возвращаются. */
    abstract findOwned(ownerId: string, fileIds: string[]): Promise<ChatFileRef[]>;
    /** Открывает содержимое файла, или null, если его нет. */
    abstract open(fileId: string): Promise<OpenedChatFile | null>;
}
