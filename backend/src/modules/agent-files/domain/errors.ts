import { BaseError } from '../../../shared/errors';

export const WorkspaceErrorCode = {
    InvalidName: 'AGENT_FILES.INVALID_NAME',
    NameTaken: 'AGENT_FILES.NAME_TAKEN',
    NotFound: 'AGENT_FILES.NOT_FOUND',
    Closed: 'AGENT_FILES.WORKSPACE_CLOSED',
    InvalidLimits: 'AGENT_FILES.INVALID_LIMITS',
    InvalidSpec: 'AGENT_FILES.INVALID_SPEC',
    InvalidScript: 'AGENT_FILES.INVALID_SCRIPT',
    ScriptBusy: 'AGENT_FILES.SCRIPT_BUSY',
    FileCountLimit: 'AGENT_FILES.FILE_COUNT_LIMIT',
    TotalSizeLimit: 'AGENT_FILES.TOTAL_SIZE_LIMIT',
    PathOutside: 'AGENT_FILES.PATH_OUTSIDE',
    Corrupted: 'AGENT_FILES.CORRUPTED',
    PasswordProtected: 'AGENT_FILES.PASSWORD_PROTECTED',
    NotXlsx: 'AGENT_FILES.NOT_XLSX',
    NotDocx: 'AGENT_FILES.NOT_DOCX',
    NotPptx: 'AGENT_FILES.NOT_PPTX',
    BinaryFile: 'AGENT_FILES.BINARY_FILE',
    Expired: 'AGENT_FILES.EXPIRED',
    UnsupportedKind: 'AGENT_FILES.UNSUPPORTED_KIND',
} as const;

export type WorkspaceErrorCode = (typeof WorkspaceErrorCode)[keyof typeof WorkspaceErrorCode];

/** Типизированная ошибка рабочей папки и инструментов файлов; текст сообщения показывается агенту. */
export class WorkspaceError extends BaseError {
    constructor(
        readonly code: WorkspaceErrorCode,
        message: string,
        cause?: Error,
    ) {
        super(message, cause);
    }
}

/** Превышен лимит числа файлов или суммарного размера рабочей папки. */
export class WorkspaceLimitError extends WorkspaceError {
    constructor(
        code: typeof WorkspaceErrorCode.FileCountLimit | typeof WorkspaceErrorCode.TotalSizeLimit,
        message: string,
        readonly limit: number,
    ) {
        super(code, message);
    }
}

export const DocumentErrorCode = {
    InvalidSpec: 'AGENT_FILES.DOCUMENT.INVALID_SPEC',
    VerificationRequired: 'AGENT_FILES.DOCUMENT.VERIFICATION_REQUIRED',
    VerificationRoundsExhausted: 'AGENT_FILES.DOCUMENT.VERIFICATION_ROUNDS_EXHAUSTED',
    ReviewUnavailable: 'AGENT_FILES.DOCUMENT.REVIEW_UNAVAILABLE',
    EditOperation: 'AGENT_FILES.DOCUMENT.EDIT_OPERATION',
    RenderUnavailable: 'AGENT_FILES.DOCUMENT.RENDER_UNAVAILABLE',
    RenderTimeout: 'AGENT_FILES.DOCUMENT.RENDER_TIMEOUT',
    BrandCatalogInvalid: 'AGENT_FILES.DOCUMENT.BRAND_CATALOG_INVALID',
    VerificationInternal: 'AGENT_FILES.DOCUMENT.VERIFICATION_INTERNAL',
    UnsupportedExportKind: 'AGENT_FILES.DOCUMENT.UNSUPPORTED_EXPORT_KIND',
    PdfExportNotVerified: 'AGENT_FILES.DOCUMENT.PDF_EXPORT_NOT_VERIFIED',
    PdfExportUnavailable: 'AGENT_FILES.DOCUMENT.PDF_EXPORT_UNAVAILABLE',
    PdfProvenance: 'AGENT_FILES.DOCUMENT.PDF_PROVENANCE',
} as const;

export type DocumentErrorCode = (typeof DocumentErrorCode)[keyof typeof DocumentErrorCode];

/** Ошибка проверки и публикации офисных файлов; текст сообщения возвращается агенту. */
export abstract class DocumentError extends BaseError {
    abstract override readonly code: DocumentErrorCode;
}

export class InvalidDocumentSpecError extends DocumentError {
    readonly code = DocumentErrorCode.InvalidSpec;
}

/** Файл изменён после последней проверки. */
export class DocumentVerificationRequiredError extends DocumentError {
    readonly code = DocumentErrorCode.VerificationRequired;
}

export class VerificationRoundsExhaustedError extends DocumentError {
    readonly code = DocumentErrorCode.VerificationRoundsExhausted;
}

/** Визуальная оценка недоступна: модель не ответила или вернула невалидный ответ. */
export class DocumentReviewUnavailableError extends DocumentError {
    readonly code = DocumentErrorCode.ReviewUnavailable;
}

/** Непредвиденная ошибка проверки: файл остаётся непроверенным; подробности только в логе. */
export class VerificationInternalError extends DocumentError {
    readonly code = DocumentErrorCode.VerificationInternal;

    constructor(cause?: Error) {
        super('проверка не выполнена из-за внутренней ошибки, повторите позже', cause);
    }
}

/** Неприменимая операция точечной правки: номер операции (с 1) и причина; файл при этом не меняется. */
export class EditOperationError extends DocumentError {
    readonly code = DocumentErrorCode.EditOperation;

    constructor(
        readonly operation: number,
        readonly reason: string,
    ) {
        super(`операция ${String(operation)}: ${reason}`);
    }
}

/** Каталог бренда повреждён или неполон: в тексте путь поля или имя файла; останавливает старт. */
export class BrandCatalogInvalidError extends DocumentError {
    readonly code = DocumentErrorCode.BrandCatalogInvalid;
}

/** Экспорт в PDF запрошен для файла не того типа: поддерживаются только docx и pptx. */
export class UnsupportedExportKindError extends DocumentError {
    readonly code = DocumentErrorCode.UnsupportedExportKind;
}

/** Экспортируемая версия файла не проверена через file_verify. */
export class PdfExportNotVerifiedError extends DocumentError {
    readonly code = DocumentErrorCode.PdfExportNotVerified;
}

/** Рендер для экспорта недоступен или не уложился в срок. */
export class PdfExportUnavailableError extends DocumentError {
    readonly code = DocumentErrorCode.PdfExportUnavailable;
}

/** PDF не получен экспортом из проверенного неизменённого файла. */
export class PdfProvenanceError extends DocumentError {
    readonly code = DocumentErrorCode.PdfProvenance;
}
