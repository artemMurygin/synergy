export interface AttachmentDownloadLink {
    url: string;
    expiresAt: Date;
}

/**
 * Порт портала к файлам: вложения заявки живут в модуле files.
 * Ошибки портала: нет файла или он чужой -> RequestAttachmentNotFoundError;
 * удалён или истёк -> RequestAttachmentGoneError; recording или иной непригодный вид ->
 * RequestAttachmentKindNotAllowedError; уже закреплён -> RequestAttachmentInUseError.
 */
export abstract class RequestAttachmentFilesPort {
    /**
     * Закрепляет файлы владельца (бессрочное хранение). Выполняется в ambient-транзакции.
     * Ошибки: NotFound, Gone, KindNotAllowed, InUse.
     */
    abstract pin(ownerId: string, fileIds: readonly string[]): Promise<void>;

    /**
     * Ссылка на скачивание закреплённого файла без проверки владельца.
     * Ошибки: NotFound, Gone; DownloadLinksUnavailableError пробрасывается (503).
     */
    abstract createDownloadLink(fileId: string): Promise<AttachmentDownloadLink>;

    /** Удаляет закреплённый файл владельца. Ошибка хранилища пробрасывается. */
    abstract delete(ownerId: string, fileId: string): Promise<void>;
}
