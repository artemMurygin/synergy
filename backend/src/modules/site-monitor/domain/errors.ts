import { ArgumentInvalidError, BaseError } from '../../../shared/errors';

export const SiteMonitorErrorCode = {
    InvalidReport: 'SITE_MONITOR_INVALID_RUN',
    RunNotFound: 'SITE_MONITOR_RUN_NOT_FOUND',
    RunNotUploading: 'SITE_MONITOR_RUN_NOT_UPLOADING',
    ShotNotExpected: 'SITE_MONITOR_SHOT_NOT_EXPECTED',
    InvalidShotImage: 'SITE_MONITOR_INVALID_SHOT_IMAGE',
    CardNotFound: 'SITE_MONITOR_CARD_NOT_FOUND',
    ShotNotFound: 'SITE_MONITOR_SHOT_NOT_FOUND',
    InvalidRunTransition: 'SITE_MONITOR_INVALID_RUN_TRANSITION',
    IngestDisabled: 'SITE_MONITOR_INGEST_DISABLED',
    AnalyticsQuery: 'SITE_MONITOR_ANALYTICS_QUERY',
} as const;

/** Модель отчёта нарушает инварианты (повтор ключей, неизвестная метка, дата и т.п.). */
export class InvalidMonitorReportError extends ArgumentInvalidError {
    override readonly code: string = SiteMonitorErrorCode.InvalidReport;
}

export class RunNotFoundError extends BaseError {
    readonly code = SiteMonitorErrorCode.RunNotFound;

    constructor(readonly runRef: string) {
        super(`Site monitor run ${runRef} not found`);
    }
}

export class RunNotUploadingError extends BaseError {
    readonly code = SiteMonitorErrorCode.RunNotUploading;

    constructor(readonly runId: string) {
        super(`Site monitor run ${runId} is not accepting uploads`);
    }
}

export class ShotNotExpectedError extends BaseError {
    readonly code = SiteMonitorErrorCode.ShotNotExpected;

    constructor(cardKey: string, blockKey: string, side: string) {
        super(`Shot ${cardKey}/${blockKey}/${side} is not expected`);
    }
}

export class InvalidShotImageError extends BaseError {
    readonly code = SiteMonitorErrorCode.InvalidShotImage;

    constructor(reason = 'Shot is not a PNG image') {
        super(reason);
    }
}

export class CardNotFoundError extends BaseError {
    readonly code = SiteMonitorErrorCode.CardNotFound;

    constructor(readonly cardKey: string) {
        super(`Change card ${cardKey} not found`);
    }
}

export class ShotNotFoundError extends BaseError {
    readonly code = SiteMonitorErrorCode.ShotNotFound;

    constructor() {
        super('Shot not found');
    }
}

export class InvalidRunTransitionError extends BaseError {
    readonly code = SiteMonitorErrorCode.InvalidRunTransition;

    constructor(from: string, to: string) {
        super(`Run cannot move from ${from} to ${to}`);
    }
}

export class IngestDisabledError extends BaseError {
    readonly code = SiteMonitorErrorCode.IngestDisabled;

    constructor() {
        super('Site monitor ingest is disabled: SITE_MONITOR_INGEST_TOKEN is not set');
    }
}

export type AnalyticsQueryErrorReason = 'rejected' | 'timeout' | 'invalid';

/** Аналитический запрос отклонён или не выполнен; `message` — текст для агента. */
export class AnalyticsQueryError extends BaseError {
    readonly code = SiteMonitorErrorCode.AnalyticsQuery;

    constructor(
        readonly reason: AnalyticsQueryErrorReason,
        message: string,
    ) {
        super(message);
    }
}
