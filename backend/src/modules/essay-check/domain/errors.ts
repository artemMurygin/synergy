/** Domain errors of the essay-check module. Mapped to HTTP in interface/http/essay-check-error-status.ts. */
export class EssayCheckInvalidInputError extends Error {
    readonly code = 'ESSAY_CHECK_INVALID_INPUT';
    constructor(message = 'Invalid essay check input') {
        super(message);
        this.name = 'EssayCheckInvalidInputError';
    }
}

export class EssayTextTooLongError extends Error {
    readonly code = 'ESSAY_TEXT_TOO_LONG';
    constructor(message = 'Essay text is too long') {
        super(message);
        this.name = 'EssayTextTooLongError';
    }
}

export class EssayFileTooLargeError extends Error {
    readonly code = 'ESSAY_FILE_TOO_LARGE';
    constructor(message = 'Essay file is too large') {
        super(message);
        this.name = 'EssayFileTooLargeError';
    }
}

export class EssayFileUnsupportedError extends Error {
    readonly code = 'ESSAY_FILE_UNSUPPORTED';
    constructor(message = 'Essay file type is not supported') {
        super(message);
        this.name = 'EssayFileUnsupportedError';
    }
}

export class EssayFileUnreadableError extends Error {
    readonly code = 'ESSAY_FILE_UNREADABLE';
    constructor(message = 'Essay file cannot be read') {
        super(message);
        this.name = 'EssayFileUnreadableError';
    }
}

export class EssayCheckRateLimitedError extends Error {
    readonly code = 'ESSAY_CHECK_RATE_LIMITED';
    constructor(readonly retryAfterSec: number) {
        super('Essay check rate limit exceeded');
        this.name = 'EssayCheckRateLimitedError';
    }
}

export class EssayCheckNotFoundError extends Error {
    readonly code = 'ESSAY_CHECK_NOT_FOUND';
    constructor(message = 'Essay check not found') {
        super(message);
        this.name = 'EssayCheckNotFoundError';
    }
}

export class EssayCheckNotReadyError extends Error {
    readonly code = 'ESSAY_CHECK_NOT_READY';
    constructor(message = 'Essay check is not ready') {
        super(message);
        this.name = 'EssayCheckNotReadyError';
    }
}

export class EssayCheckInvalidTransitionError extends Error {
    readonly code = 'ESSAY_CHECK_INVALID_TRANSITION';
    constructor(from: string, to: string) {
        super(`Invalid essay check transition: ${from} -> ${to}`);
        this.name = 'EssayCheckInvalidTransitionError';
    }
}

export class EssayGradingFailedError extends Error {
    readonly code = 'ESSAY_GRADING_FAILED';
    constructor(message = 'Essay grading failed') {
        super(message);
        this.name = 'EssayGradingFailedError';
    }
}

export class InvalidEssayCheckResultError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InvalidEssayCheckResultError';
    }
}
