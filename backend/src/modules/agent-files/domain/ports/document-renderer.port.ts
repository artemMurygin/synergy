import { DocumentError, DocumentErrorCode } from '../errors';
import type { OfficeFileKind } from '../verification/office-file-kind';

/** Результат рендера: PDF и для таблицы копия с пересчитанными формулами. */
export interface RenderedDocument {
    pdf: Buffer;
    recalculatedXlsx?: Buffer;
}

/** Средство рендера недоступно: нет бинарника, ненулевой код выхода или нет выходного файла. */
export class RenderUnavailableError extends DocumentError {
    readonly code = DocumentErrorCode.RenderUnavailable;
}

/** Рендер не уложился в общий срок (с учётом ожидания слота). */
export class RenderTimeoutError extends DocumentError {
    readonly code = DocumentErrorCode.RenderTimeout;
}

/** Рендер офисного файла в PDF. */
export abstract class DocumentRendererPort {
    abstract render(input: {
        file: Buffer;
        fileName: string;
        kind: OfficeFileKind;
        /** Рабочая папка запуска: во вложенных временных папках создаются профиль и промежуточные файлы. */
        workDir: string;
    }): Promise<RenderedDocument>;
}
