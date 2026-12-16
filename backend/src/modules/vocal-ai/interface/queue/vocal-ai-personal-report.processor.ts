import { Processor } from '@nestjs/bullmq';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { PermanentDeliveryError } from '../../../../shared/outbox/domain/delivery-errors';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { PersonalReportSettingsPort } from '../../application/personal-report/personal-report-settings.port';
import { RunPersonalReportsUseCase } from '../../application/personal-report/run-personal-reports.use-case';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

type PersonalReportJob = Pick<
    Job,
    'id' | 'timestamp' | 'opts' | 'data' | 'moveToDelayed' | 'updateData'
>;

const retryStateSchema = z.object({
    transientRetries: z.number().int().nonnegative().default(0),
    /** Отделы с постоянным сбоем доставки: в повторах задания не обрабатываются. */
    failedDepartmentIds: z.array(z.string()).default([]),
});

type RetryState = z.infer<typeof retryStateSchema>;

@Processor(QUEUE_NAMES.VOCAL_AI_PERSONAL_REPORT)
export class VocalAiPersonalReportProcessor extends GracefulWorkerHost {
    constructor(
        private readonly runReports: RunPersonalReportsUseCase,
        private readonly settings: PersonalReportSettingsPort,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiPersonalReportProcessor.name);
    }

    async process(job: PersonalReportJob, token?: string): Promise<void> {
        // job.timestamp у заданий планировщика — момент предыдущего запуска, а не срабатывания cron.
        const scheduledAt = job.opts.prevMillis ?? job.timestamp + (job.opts.delay ?? 0);
        const formedAt = new Date(scheduledAt);
        const parsed = retryStateSchema.safeParse(job.data);
        const state: RetryState = parsed.success
            ? parsed.data
            : { transientRetries: 0, failedDepartmentIds: [] };
        try {
            const results = await this.runReports.execute({
                formedAt,
                send: true,
                ...(state.failedDepartmentIds.length > 0
                    ? { excludeDepartmentIds: state.failedDepartmentIds }
                    : {}),
            });
            this.logger.info(
                {
                    jobId: job.id,
                    formedAt: formedAt.toISOString(),
                    count: results.length,
                    outcomes: results.map((r) => `${r.departmentId}:${r.outcome}`),
                },
                'Vocal AI personal reports processed',
            );
            const delays = results.flatMap((r) =>
                r.retryAfterMs === undefined ? [] : [r.retryAfterMs],
            );
            const failedDepartmentIds = [
                ...state.failedDepartmentIds,
                ...results.filter((r) => r.permanentFailure === true).map((r) => r.departmentId),
            ];
            if (delays.length > 0) {
                await this.retryLater(
                    job,
                    Math.max(...delays),
                    formedAt,
                    { ...state, failedDepartmentIds },
                    token,
                );
            }
            if (failedDepartmentIds.length > state.failedDepartmentIds.length) {
                this.logger.error(
                    { jobId: job.id, formedAt: formedAt.toISOString(), failedDepartmentIds },
                    'Vocal AI personal reports failed permanently for some departments',
                );
                throw new UnrecoverableError('Personal report delivery failed permanently');
            }
        } catch (error) {
            if (error instanceof PermanentDeliveryError) {
                this.logger.error(
                    { jobId: job.id, formedAt: formedAt.toISOString(), err: error },
                    'Vocal AI personal reports failed permanently',
                );
                throw new UnrecoverableError(error.message);
            }
            throw error;
        }
    }

    private async retryLater(
        job: PersonalReportJob,
        retryAfterMs: number,
        formedAt: Date,
        state: RetryState,
        token: string | undefined,
    ): Promise<never> {
        const retries = state.transientRetries;
        if (retries >= this.settings.attempts) {
            this.logger.error(
                { jobId: job.id, formedAt: formedAt.toISOString(), retries },
                'Vocal AI personal reports retries exhausted',
            );
            throw new UnrecoverableError('Retries exhausted: personal reports delivery postponed');
        }
        const delayMs = Math.max(retryAfterMs, this.settings.backoffMs * 2 ** retries);
        await job.updateData({
            transientRetries: retries + 1,
            ...(state.failedDepartmentIds.length > 0
                ? { failedDepartmentIds: state.failedDepartmentIds }
                : {}),
        });
        await job.moveToDelayed(Date.now() + delayMs, token);
        this.logger.warn(
            { jobId: job.id, formedAt: formedAt.toISOString(), retries: retries + 1, delayMs },
            'Vocal AI personal reports delivery postponed',
        );
        throw new DelayedError();
    }
}
