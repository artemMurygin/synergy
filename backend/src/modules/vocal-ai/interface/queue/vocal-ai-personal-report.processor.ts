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

const retryStateSchema = z.object({ transientRetries: z.number().int().nonnegative() });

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
        try {
            const results = await this.runReports.execute({ formedAt, send: true });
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
            if (delays.length > 0) {
                await this.retryLater(job, Math.max(...delays), formedAt, token);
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
        token: string | undefined,
    ): Promise<never> {
        const parsed = retryStateSchema.safeParse(job.data);
        const retries = parsed.success ? parsed.data.transientRetries : 0;
        if (retries >= this.settings.attempts) {
            this.logger.error(
                { jobId: job.id, formedAt: formedAt.toISOString(), retries },
                'Vocal AI personal reports retries exhausted',
            );
            throw new UnrecoverableError('Retries exhausted: personal reports delivery postponed');
        }
        const delayMs = Math.max(retryAfterMs, this.settings.backoffMs * 2 ** retries);
        await job.updateData({ transientRetries: retries + 1 });
        await job.moveToDelayed(Date.now() + delayMs, token);
        this.logger.warn(
            { jobId: job.id, formedAt: formedAt.toISOString(), retries: retries + 1, delayMs },
            'Vocal AI personal reports delivery postponed',
        );
        throw new DelayedError();
    }
}
