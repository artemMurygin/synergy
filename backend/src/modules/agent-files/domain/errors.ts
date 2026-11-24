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
