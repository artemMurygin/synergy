import { Inject } from '@nestjs/common';
import { Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { EssayCheckMaintenance } from './essay-check-maintenance';
import {
    ESSAY_CHECK_JOB_NAMES,
    ESSAY_CHECK_PROCESSING,
    ESSAY_CHECK_QUEUE_NAME,
    type EssayCheckProcessing,
} from './essay-check-queue.constants';

export interface EssayCheckWorkerConfig {
    ESSAY_CHECK_CONCURRENCY: number;
}

const jobDataSchema = z.object({ checkId: z.string().min(1) });

@Processor(ESSAY_CHECK_QUEUE_NAME)
export class EssayCheckWorker extends GracefulWorkerHost implements OnApplicationBootstrap {
    constructor(
        @Inject(ESSAY_CHECK_PROCESSING) private readonly processCheck: EssayCheckProcessing,
        private readonly maintenance: EssayCheckMaintenance,
        private readonly config: ConfigService<EssayCheckWorkerConfig, true>,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(EssayCheckWorker.name);
    }

    // `@Processor` takes only static options, so concurrency is set after start.
    onApplicationBootstrap(): void {
        this.worker.concurrency = this.config.get('ESSAY_CHECK_CONCURRENCY', { infer: true });
    }

    async process(job: Job): Promise<unknown> {
        if (job.name === ESSAY_CHECK_JOB_NAMES.PURGE) return this.maintenance.purge();

        const parsed = jobDataSchema.safeParse(job.data);
        if (!parsed.success) {
            this.logger.error({ jobId: job.id }, 'Essay check job payload is invalid');
            throw new UnrecoverableError('Invalid essay check job payload');
        }
        // `attemptsMade` counts finished failed attempts; the current one is not included.
        const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        await this.processCheck.execute({ checkId: parsed.data.checkId, isLastAttempt });
        return undefined;
    }
}
