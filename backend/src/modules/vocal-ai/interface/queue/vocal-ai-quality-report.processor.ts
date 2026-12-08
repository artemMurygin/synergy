import { Processor } from '@nestjs/bullmq';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../shared/outbox/domain/delivery-errors';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { SendDailyQualityReportUseCase } from '../../application/quality-report/send-daily-quality-report.use-case';
import { QualityReportSettings } from '../../infrastructure/config/quality-report-settings';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

type QualityReportJob = Pick<
    Job,
    'id' | 'timestamp' | 'opts' | 'data' | 'moveToDelayed' | 'updateData'
>;

const retryStateSchema = z.object({ transientRetries: z.number().int().nonnegative() });

@Processor(QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT)
export class VocalAiQualityReportProcessor extends GracefulWorkerHost {
    constructor(
        private readonly sendReport: SendDailyQualityReportUseCase,
        private readonly settings: QualityReportSettings,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiQualityReportProcessor.name);
    }

    async process(job: QualityReportJob, token?: string): Promise<void> {
        // job.timestamp у заданий планировщика — момент предыдущего запуска, а не срабатывания cron.
        const scheduledAt = job.opts.prevMillis ?? job.timestamp + (job.opts.delay ?? 0);
        const formedAt = new Date(scheduledAt);
        try {
            const { outcome } = await this.sendReport.execute({ formedAt });
            this.logger.info(
                { jobId: job.id, formedAt: formedAt.toISOString(), outcome },
                'Vocal AI quality report processed',
            );
        } catch (error) {
            if (error instanceof PermanentDeliveryError) {
                this.logger.error(
                    { jobId: job.id, formedAt: formedAt.toISOString(), err: error },
                    'Vocal AI quality report failed permanently',
                );
                throw new UnrecoverableError(error.message);
            }
            if (error instanceof RetryLaterDeliveryError) {
                await this.retryLater(job, error, formedAt, token);
            }
            throw error;
        }
    }

    private async retryLater(
        job: QualityReportJob,
        error: RetryLaterDeliveryError,
        formedAt: Date,
        token: string | undefined,
    ): Promise<never> {
        const parsed = retryStateSchema.safeParse(job.data);
        const retries = parsed.success ? parsed.data.transientRetries : 0;
        if (retries >= this.settings.attempts) {
            this.logger.error(
                { jobId: job.id, formedAt: formedAt.toISOString(), retries, err: error },
                'Vocal AI quality report retries exhausted',
            );
            throw new UnrecoverableError(`Retries exhausted: ${error.message}`);
        }
        const delayMs = Math.max(error.retryAfterMs, this.settings.backoffMs * 2 ** retries);
        await job.updateData({ transientRetries: retries + 1 });
        await job.moveToDelayed(Date.now() + delayMs, token);
        this.logger.warn(
            {
                jobId: job.id,
                formedAt: formedAt.toISOString(),
                retries: retries + 1,
                delayMs,
                err: error,
            },
            'Vocal AI quality report delivery postponed',
        );
        throw new DelayedError();
    }
}
