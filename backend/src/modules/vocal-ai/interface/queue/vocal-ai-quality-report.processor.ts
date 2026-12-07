import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { SendDailyQualityReportUseCase } from '../../application/quality-report/send-daily-quality-report.use-case';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

type QualityReportJob = Pick<Job, 'id' | 'timestamp'>;

/**
 * Дата формирования берётся из `job.timestamp`: повторы одного задания получают ту же дату.
 * `RetryLaterDeliveryError` и `PermanentDeliveryError` use case пробрасываются в BullMQ.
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

    async process(job: QualityReportJob): Promise<void> {
        const formedAt = new Date(job.timestamp);
        const { outcome } = await this.sendReport.execute({ formedAt });
        this.logger.info(
            { jobId: job.id, formedAt: formedAt.toISOString(), outcome },
            'Vocal AI quality report processed',
        );
    }
}
