export type UserFileKind = 'recording' | 'document' | 'image';

export interface UserFileRef {
    id: string;
    name: string;
    mediaType: string;
    kind: UserFileKind;
    sizeBytes: number;
}

export type FindOwnedFileResult =
    | { status: 'found'; file: UserFileRef }
    /** Чужой или несуществующий файл. */
    | { status: 'not_found' }
    /** Удалён по сроку хранения. */
    | { status: 'expired' };

export interface SaveDocumentInput {
    ownerId: string;
    name: string;
    mediaType: string;
    buffer: Buffer;
}

/** Доступ специалиста к файлам пользователя (модуль files). Владелец берётся только из контекста запуска. */
export abstract class UserFilesPort {
    abstract findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult>;
    /** Содержимое файла; null, если файл недоступен. */
    abstract open(fileId: string): Promise<Buffer | null>;
    /** Сохраняет созданный документ как обычный файл владельца. */
    abstract saveDocument(input: SaveDocumentInput): Promise<UserFileRef>;
}
