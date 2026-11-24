import { HttpException, HttpStatus } from '@nestjs/common';
import {
    EssayCheckInvalidInputError,
    EssayCheckNotFoundError,
    EssayCheckNotReadyError,
    EssayCheckRateLimitedError,
    EssayFileTooLargeError,
    EssayFileUnreadableError,
    EssayFileUnsupportedError,
    EssayTextTooLongError,
} from '../../domain/errors';

const UNREADABLE_HINT =
    'The file cannot be read (broken, password-protected or a scan): paste the text instead';

function httpError(
    status: HttpStatus,
    code: string,
    message: string,
    extra: object = {},
): HttpException {
    return new HttpException({ statusCode: status, code, message, ...extra }, status);
}

/**
 * Domain errors of essay-check are plain errors, not shared BaseError: they become HTTP errors
 * here. The global filter adds `Retry-After` from `retryAfterSeconds`. Unknown errors yield undefined.
 */
export function toEssayCheckHttpException(error: unknown): HttpException | undefined {
    if (error instanceof EssayCheckInvalidInputError || error instanceof EssayTextTooLongError) {
        return httpError(HttpStatus.BAD_REQUEST, error.code, error.message);
    }
    if (error instanceof EssayFileTooLargeError) {
        return httpError(HttpStatus.PAYLOAD_TOO_LARGE, error.code, error.message);
    }
    if (error instanceof EssayFileUnsupportedError) {
        return httpError(HttpStatus.UNSUPPORTED_MEDIA_TYPE, error.code, error.message);
    }
    if (error instanceof EssayFileUnreadableError) {
        return httpError(HttpStatus.UNPROCESSABLE_ENTITY, error.code, UNREADABLE_HINT);
    }
    if (error instanceof EssayCheckRateLimitedError) {
        return httpError(HttpStatus.TOO_MANY_REQUESTS, error.code, error.message, {
            retryAfterSeconds: error.retryAfterSec,
        });
    }
    if (error instanceof EssayCheckNotFoundError) {
        return httpError(HttpStatus.NOT_FOUND, error.code, error.message);
    }
    if (error instanceof EssayCheckNotReadyError) {
        return httpError(HttpStatus.CONFLICT, error.code, error.message);
    }
    return undefined;
}
