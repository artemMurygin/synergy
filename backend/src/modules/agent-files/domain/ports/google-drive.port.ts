import type { ChatBinding } from '../google/chat-binding';
import type { DocumentTemplate } from '../google/document-template';
import type { GoogleFile } from '../google/google-file';
import type { ExportFormat, GoogleFileKind } from '../google/google-file-kind';
import type { RemoteFileId } from '../google/remote-file-id';

/** Google Drive общего диска: файлы, привязка к чату, права, экспорт. */
export abstract class GoogleDrivePort {
    /** Создание с конвертацией (HTML для документа, офисный файл при импорте). */
    abstract createFromContent(input: {
        title: string;
        kind: GoogleFileKind;
        content: Buffer;
        contentMime: string;
        binding: ChatBinding;
    }): Promise<GoogleFile>;
    /** Пустая таблица или презентация. */
    abstract createEmpty(input: {
        title: string;
        kind: GoogleFileKind;
        binding: ChatBinding;
    }): Promise<GoogleFile>;
    /** Копия шаблона в папку общего диска. */
    abstract copyTemplate(input: {
        template: DocumentTemplate;
        title: string;
        binding: ChatBinding;
    }): Promise<GoogleFile>;
    /** Перезапись содержимого тем же `fileId`. */
    abstract replaceContent(input: {
        id: RemoteFileId;
        content: Buffer;
        contentMime: string;
    }): Promise<GoogleFile>;
    /** Снимок с `version`, привязкой и `webViewLink`. */
    abstract get(id: RemoteFileId): Promise<GoogleFile>;
    /** Файлы чата по `appProperties`. */
    abstract listBound(threadId: string): Promise<GoogleFile[]>;
    abstract export(input: {
        id: RemoteFileId;
        format: ExportFormat;
        sheetGid?: number;
    }): Promise<Buffer>;
    /** Право редактора без письма; существующее право — не ошибка. */
    abstract grantWriter(input: { id: RemoteFileId; email: string }): Promise<void>;
    /** Временный файл изображения для вставки в слайд. */
    abstract uploadTemporaryImage(input: {
        name: string;
        content: Buffer;
        mime: string;
    }): Promise<{ id: RemoteFileId; url: string }>;
    abstract deleteFile(id: RemoteFileId): Promise<void>;
}
