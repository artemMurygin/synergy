import type { RequestIds } from '../../../../shared/context/request-id';

export const ESSAY_CHECK_QUEUE_NAME = 'essay-check';

export const ESSAY_CHECK_JOB_NAMES = {
    CHECK_ESSAY: 'check-essay',
    PURGE: 'purge-essay-checks',
} as const;

export const ESSAY_CHECK_PURGE_SCHEDULER_ID = 'purge-essay-checks';
export const ESSAY_CHECK_TIME_ZONE = 'Europe/Moscow';
export const ESSAY_CHECK_ATTEMPTS = 2;
export const ESSAY_CHECK_BACKOFF_MS = 5_000;

export interface EssayCheckJobData {
    readonly checkId: string;
    /** Request context of the POST that queued the job (see logging.md). */
    readonly requestIds?: RequestIds;
}

/** Narrow views of the application use cases the queue adapters call. */
export interface EssayCheckProcessing {
    execute(input: { checkId: string; isLastAttempt: boolean }): Promise<unknown>;
}
export interface EssayCheckPurging {
    execute(input: { now: Date }): Promise<{ deleted: number; markedFailed: number }>;
}
export const ESSAY_CHECK_PROCESSING = Symbol('ESSAY_CHECK_PROCESSING');
export const ESSAY_CHECK_PURGING = Symbol('ESSAY_CHECK_PURGING');
