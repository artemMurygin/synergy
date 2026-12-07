import { Processor } from '@nestjs/bullmq';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../shared/outbox/domain/delivery-errors';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { SendDailyQualityReportUseCase } from '../../application/quality-report/send-daily-quality-report.use-case';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

type QualityReportJob = Pick<Job, 'id' | 'timestamp' | 'opts' | 'moveToDelayed'>;

/**
 * Дата формирования — время по расписанию: `opts.prevMillis` (BullMQ кладёт туда момент срабатывания
 * cron), иначе `timestamp + delay`. `job.timestamp` — момент создания задания (предыдущий запуск),
 * поэтому сам по себе не годится. Повторы одного задания получают ту же дату.
 * `PermanentDeliveryError` -> `UnrecoverableError` (без повторов, чтобы не слать отчёт дважды);
 * `RetryLaterDeliveryError` -> перенос задания на `retryAfterMs` и `DelayedError`.
 */
@Processor(QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT)
export class VocalAiQualityReportProcessor extends GracefulWorkerHost {
    constructor(
        private readonly sendReport: SendDailyQualityReportUseCase,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiQualityReportProcessor.name);
    }

    async process(job: QualityReportJob, token?: string): Promise<void> {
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
                throw new UnrecoverableError(error.message);
            }
            if (error instanceof RetryLaterDeliveryError) {
                await job.moveToDelayed(Date.now() + error.retryAfterMs, token);
                throw new DelayedError();
            }
            throw error;
        }
    }
}
