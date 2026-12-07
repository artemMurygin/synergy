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
    InvalidScript: 'AGENT_FILES.INVALID_SCRIPT',
    ExecutionBusy: 'AGENT_FILES.EXECUTION_BUSY',
    ScriptTimeout: 'AGENT_FILES.SCRIPT_TIMEOUT',
    ConversionFailed: 'AGENT_FILES.CONVERSION_FAILED',
    OfficeTimeout: 'AGENT_FILES.OFFICE_TIMEOUT',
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

/** Все слоты выполнения заняты дольше времени ожидания. */
export class ExecutionBusyError extends WorkspaceError {
    constructor() {
        super(WorkspaceErrorCode.ExecutionBusy, 'сервис файлов занят, повторите позже');
    }
}

/** Скрипт не уложился во время выполнения; процесс и потомки завершены. */
export class ScriptTimeoutError extends WorkspaceError {
    constructor(readonly limitSec: number) {
        super(
            WorkspaceErrorCode.ScriptTimeout,
            `превышено время выполнения: ${String(limitSec)} с`,
        );
    }
}

/** Конвертация или рендер LibreOffice не удались (файл повреждён, неподдерживаемый формат). */
export class ConversionFailedError extends WorkspaceError {
    constructor(reason: string, cause?: Error) {
        super(WorkspaceErrorCode.ConversionFailed, `не удалось сконвертировать: ${reason}`, cause);
    }
}

/** Операция LibreOffice (конвертация, пересчёт, рендер) превысила время. */
export class OfficeTimeoutError extends WorkspaceError {
    constructor() {
        super(WorkspaceErrorCode.OfficeTimeout, 'превышено время конвертации');
    }
}
