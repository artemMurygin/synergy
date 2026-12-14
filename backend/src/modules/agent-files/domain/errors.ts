import { BaseError } from '../../../shared/errors';

export const WorkspaceErrorCode = {
    InvalidName: 'AGENT_FILES.INVALID_NAME',
    NameTaken: 'AGENT_FILES.NAME_TAKEN',
    NotFound: 'AGENT_FILES.NOT_FOUND',
    Closed: 'AGENT_FILES.WORKSPACE_CLOSED',
    InvalidLimits: 'AGENT_FILES.INVALID_LIMITS',
    InvalidSpec: 'AGENT_FILES.INVALID_SPEC',
    FileCountLimit: 'AGENT_FILES.FILE_COUNT_LIMIT',
    TotalSizeLimit: 'AGENT_FILES.TOTAL_SIZE_LIMIT',
    PathOutside: 'AGENT_FILES.PATH_OUTSIDE',
    Corrupted: 'AGENT_FILES.CORRUPTED',
    PasswordProtected: 'AGENT_FILES.PASSWORD_PROTECTED',
    NotXlsx: 'AGENT_FILES.NOT_XLSX',
    NotDocx: 'AGENT_FILES.NOT_DOCX',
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

export const RemoteDocumentErrorCode = {
    InvalidFileId: 'AGENT_FILES.GOOGLE.INVALID_FILE_ID',
    UnsupportedExportFormat: 'AGENT_FILES.GOOGLE.UNSUPPORTED_EXPORT_FORMAT',
    ForeignDocument: 'AGENT_FILES.GOOGLE.FOREIGN_DOCUMENT',
    UnknownTemplate: 'AGENT_FILES.GOOGLE.UNKNOWN_TEMPLATE',
    InvalidSpec: 'AGENT_FILES.GOOGLE.INVALID_SPEC',
    QuotaExceeded: 'AGENT_FILES.GOOGLE.QUOTA_EXCEEDED',
    ServiceUnavailable: 'AGENT_FILES.GOOGLE.SERVICE_UNAVAILABLE',
    AccessDenied: 'AGENT_FILES.GOOGLE.ACCESS_DENIED',
    VerificationRequired: 'AGENT_FILES.GOOGLE.VERIFICATION_REQUIRED',
    VerificationRoundsExhausted: 'AGENT_FILES.GOOGLE.VERIFICATION_ROUNDS_EXHAUSTED',
    ReviewUnavailable: 'AGENT_FILES.GOOGLE.REVIEW_UNAVAILABLE',
} as const;

export type RemoteDocumentErrorCode =
    (typeof RemoteDocumentErrorCode)[keyof typeof RemoteDocumentErrorCode];

/** Ошибка работы с Google-файлами; текст сообщения возвращается агенту. */
export abstract class RemoteDocumentError extends BaseError {
    abstract override readonly code: RemoteDocumentErrorCode;
}

export class InvalidRemoteFileIdError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.InvalidFileId;
}

export class UnsupportedExportFormatError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.UnsupportedExportFormat;
}

/** Файл создан не в этом чате или не привязан ни к одному. */
export class ForeignRemoteDocumentError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.ForeignDocument;
}

export class UnknownTemplateError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.UnknownTemplate;
}

export class InvalidRemoteSpecError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.InvalidSpec;
}

export class RemoteQuotaExceededError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.QuotaExceeded;
}

export class RemoteServiceUnavailableError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.ServiceUnavailable;
}

export class RemoteAccessDeniedError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.AccessDenied;
}

/** Файл изменён после последней проверки. */
export class DocumentVerificationRequiredError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.VerificationRequired;
}

export class VerificationRoundsExhaustedError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.VerificationRoundsExhausted;
}

/** Визуальная оценка недоступна: модель не ответила или вернула невалидный ответ. */
export class DocumentReviewUnavailableError extends RemoteDocumentError {
    readonly code = RemoteDocumentErrorCode.ReviewUnavailable;
}
