import { z } from 'zod';

export const SCREENING_QUEUE_NAME = 'recruiting-screening';
export const SCREENING_STEP_JOB_NAME = 'screening-step';

/** Попытки одного шага: после пятой неудачи задача переводится в failed/internal. */
export const SCREENING_STEP_ATTEMPTS = 5;
export const SCREENING_STEP_BACKOFF_MS = 30_000;
export const SCREENING_CONCURRENCY = 1;

const requestIdsSchema = z.object({ requestId: z.string(), correlationId: z.string() });

export const screeningStepJobDataSchema = z.object({
    screeningId: z.string().min(1),
    requestIds: requestIdsSchema.optional(),
});

export type ScreeningStepJobData = z.input<typeof screeningStepJobDataSchema>;

/** BullMQ запрещает ':' в своём jobId (кроме формы из трёх частей), поэтому разделитель '-'. */
export function screeningStepJobId(screeningId: string, page: number): string {
    return `${screeningId}-${String(page)}`;
}
