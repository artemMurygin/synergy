import { SCREENING_STEP_ATTEMPTS, SCREENING_STEP_BACKOFF_MS } from './screening-queue.constants';

/** Токен DI: повторы шага отбора (`recruitingConfig.stepAttempts`, `stepBackoffMs`). */
export const SCREENING_QUEUE_SETTINGS = Symbol('SCREENING_QUEUE_SETTINGS');

export interface ScreeningQueueSettings {
    stepAttempts: number;
    stepBackoffMs: number;
}

export const DEFAULT_SCREENING_QUEUE_SETTINGS: ScreeningQueueSettings = {
    stepAttempts: SCREENING_STEP_ATTEMPTS,
    stepBackoffMs: SCREENING_STEP_BACKOFF_MS,
};
