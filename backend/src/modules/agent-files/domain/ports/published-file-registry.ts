/**
 * Реестр опубликованных в запуске файлов: имя + хэш содержимого -> fileId.
 * Делает publish_file идемпотентным; изменённый файл получает новый fileId.
 */
export abstract class PublishedFileRegistry {
    abstract find(name: string, contentHash: string): string | undefined;
    abstract remember(name: string, contentHash: string, fileId: string): void;
}
