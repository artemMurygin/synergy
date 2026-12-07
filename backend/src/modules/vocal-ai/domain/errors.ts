import {
    ArgumentInvalidError,
    BaseError,
    ConflictError,
    NotFoundError,
} from '../../../shared/errors';
import type { CallId } from './value-objects/call-id.value-object';

export const VocalAiErrorCode = {
    InvalidTranscript: 'VOCAL_AI_INVALID_TRANSCRIPT',
    CursorRegression: 'VOCAL_AI_SYNC_CURSOR_REGRESSION',
    AuthenticationFailed: 'VOCAL_AI_AUTHENTICATION_FAILED',
    RequestFailed: 'VOCAL_AI_REQUEST_FAILED',
    CallNotFound: 'VOCAL_AI_CALL_NOT_FOUND',
    RemoteCallNotFound: 'VOCAL_AI_REMOTE_CALL_NOT_FOUND',
    TranscriptNotLoaded: 'VOCAL_AI_TRANSCRIPT_NOT_LOADED',
    AnalyticsQueryTimeout: 'VOCAL_AI_ANALYTICS_QUERY_TIMEOUT',
    QualityReportInvalidTransition: 'VOCAL_AI_QUALITY_REPORT_INVALID_TRANSITION',
} as const;

/** `lineIndex` of the transcript lines is not a contiguous, monotonically increasing sequence from 0. */
export class InvalidCallTranscriptError extends ArgumentInvalidError {
    override readonly code: string = VocalAiErrorCode.InvalidTranscript;
}

/** `advanceTo` was called with a timestamp earlier than the already stored `lastSyncedAt`. */
export class SyncCursorRegressionError extends ConflictError {
    override readonly code: string = VocalAiErrorCode.CursorRegression;
}

/** SSO login, token exchange, or token refresh/recovery against VocalAI failed. */
export class VocalAiAuthenticationError extends BaseError {
    readonly code: string = VocalAiErrorCode.AuthenticationFailed;
}

/** A VocalAI API call failed after exhausting retries, or returned an unparsable response. */
export class VocalAiRequestError extends BaseError {
    readonly code: string = VocalAiErrorCode.RequestFailed;
}

/** No call with the given callId is known to the local store. */
export class CallNotFoundError extends NotFoundError {
    override readonly code: string = VocalAiErrorCode.CallNotFound;

    constructor(callId: CallId) {
        super(`Call ${String(callId.value)} not found`);
    }
}

/** VocalAI answered 404 for a call detail request: the call no longer exists on the remote side. */
export class VocalAiCallNotFoundError extends NotFoundError {
    override readonly code: string = VocalAiErrorCode.RemoteCallNotFound;

    constructor(callId: CallId) {
        super(`VocalAI call ${String(callId.value)} not found`);
    }
}

/** The call is known, but its detail (transcript) has not been loaded yet (`detail_synced_at IS NULL`). */
export class TranscriptNotLoadedError extends ConflictError {
    override readonly code: string = VocalAiErrorCode.TranscriptNotLoaded;

    constructor(callId: CallId) {
        super(`Transcript of call ${String(callId.value)} is not loaded yet`);
    }
}

/** Аналитический SQL-запрос превысил `statement_timeout` (слишком тяжёлый запрос). */
export class AnalyticsQueryTimeoutError extends BaseError {
    readonly code: string = VocalAiErrorCode.AnalyticsQueryTimeout;

    constructor(message = 'Analytics query exceeded statement timeout') {
        super(message);
    }
}

/** Недопустимый переход статуса ежедневного отчёта качества (например, из терминального статуса). */
export class QualityReportTransitionError extends ConflictError {
    override readonly code: string = VocalAiErrorCode.QualityReportInvalidTransition;
}
