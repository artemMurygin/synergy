import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { FetchCallDetailUseCase } from '../../application/use-cases/fetch-call-detail.use-case';
import { CallId } from '../../domain/value-objects/call-id.value-object';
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
const DEFAULT_RATE_PER_SECOND = 2;

// Читается на этапе декорирования, до старта DI: тот же env, что и в env.schema.
const ratePerSecond =
    Number(process.env.VOCAL_AI_DETAIL_RATE_PER_SECOND) || DEFAULT_RATE_PER_SECOND;

@Processor(QUEUE_NAMES.VOCAL_AI_CALL_DETAIL, {
    limiter: { max: ratePerSecond, duration: 1000 },
})
export class VocalAiCallDetailProcessor extends WorkerHost {
    constructor(
        private readonly fetchCallDetail: FetchCallDetailUseCase,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiCallDetailProcessor.name);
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
