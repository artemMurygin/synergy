import type { OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnWorkerEvent, Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../../../shared/config/env.schema';
import { FetchCallDetailUseCase } from '../../application/use-cases/fetch-call-detail.use-case';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

interface VocalAiCallDetailJobData {
    callId: number;
    projectId: string;
}

type VocalAiCallDetailJob = Pick<
    Job<VocalAiCallDetailJobData>,
    'id' | 'attemptsMade' | 'opts' | 'data'
>;

const DEFAULT_ATTEMPTS = 1;
const DETAIL_RATE_WINDOW_MS = 1000;

// Лимит берётся из ConfigService при старте приложения (onApplicationBootstrap), а не из
// process.env при импорте файла; до этого воркер стартует с минимальным лимитом 1 задача/с.
@Processor(QUEUE_NAMES.VOCAL_AI_CALL_DETAIL, {
    limiter: { max: 1, duration: DETAIL_RATE_WINDOW_MS },
})
export class VocalAiCallDetailProcessor
    extends GracefulWorkerHost
    implements OnApplicationBootstrap
{
    constructor(
        private readonly fetchCallDetail: FetchCallDetailUseCase,
        private readonly logger: PinoLogger,
        private readonly config: ConfigService<Env, true>,
    ) {
        super();
        this.logger.setContext(VocalAiCallDetailProcessor.name);
    }

    onApplicationBootstrap(): void {
        const max = this.config.get('VOCAL_AI_DETAIL_RATE_PER_SECOND', { infer: true });
        this.worker.opts.limiter = { max, duration: DETAIL_RATE_WINDOW_MS };
    }

    async process(job: VocalAiCallDetailJob): Promise<void> {
        const { callId, projectId } = job.data;
        await this.fetchCallDetail.execute(new CallId(callId), projectId);
    }

    @OnWorkerEvent('failed')
    onFailed(job: VocalAiCallDetailJob | undefined, err: Error): void {
        const attemptsMade = job?.attemptsMade ?? 0;
        const attempts = job?.opts.attempts ?? DEFAULT_ATTEMPTS;
        const fields = {
            err,
            jobId: job?.id,
            callId: job?.data.callId,
            projectId: job?.data.projectId,
            attemptsMade,
            attempts,
        };
        if (attemptsMade >= attempts) {
            this.logger.error(fields, 'Vocal AI call detail fetch failed after all attempts');
            return;
        }
        this.logger.warn(fields, 'Vocal AI call detail fetch attempt failed');
    }
}
