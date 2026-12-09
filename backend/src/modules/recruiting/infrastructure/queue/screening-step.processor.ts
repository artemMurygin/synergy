import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { RequestContext } from '../../../../shared/context/request-context';
import { RunScreeningStepUseCase } from '../../application/run-screening-step.use-case';
import { SUMMARY_TOP_LIMIT } from '../../domain/format-screening-summary';
import { ClockPort } from '../../domain/ports/clock.port';
import { ResumeEvaluationRepositoryPort } from '../../domain/ports/resume-evaluation-repository.port';
import { ScreeningNotifierPort } from '../../domain/ports/screening-notifier.port';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';
import {
    SCREENING_CONCURRENCY,
    SCREENING_QUEUE_NAME,
    SCREENING_STEP_ATTEMPTS,
    screeningStepJobDataSchema,
} from './screening-queue.constants';

export type ProcessableJob = Pick<Job, 'id' | 'data' | 'attemptsMade' | 'opts'>;

/**
 * Шаг отбора. Сбой повторяется BullMQ с backoff до `attempts`; после последней попытки
 * задача получает failed/internal и итоговое сообщение, job завершается без ошибки.
 */
@Processor(SCREENING_QUEUE_NAME, { concurrency: SCREENING_CONCURRENCY })
export class ScreeningStepProcessor extends WorkerHost {
    constructor(
        private readonly runStep: RunScreeningStepUseCase,
        private readonly screenings: ScreeningRepositoryPort,
        private readonly evaluations: ResumeEvaluationRepositoryPort,
        private readonly notifier: ScreeningNotifierPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(ScreeningStepProcessor.name);
    }

    async process(job: ProcessableJob): Promise<void> {
        const parsed = screeningStepJobDataSchema.safeParse(job.data);
        if (!parsed.success) {
            this.logger.error({ jobId: job.id }, 'Screening step job payload is invalid');
            throw new UnrecoverableError('Invalid screening step job payload');
        }
        const { screeningId, requestIds } = parsed.data;
        // `attemptsMade` — число уже упавших попыток, текущая в него не входит.
        const isFinalAttempt =
            job.attemptsMade + 1 >= (job.opts.attempts ?? SCREENING_STEP_ATTEMPTS);
        const run = (): Promise<void> => this.step(screeningId, isFinalAttempt);
        await (requestIds === undefined ? run() : RequestContext.run(requestIds, run));
    }

    @OnWorkerEvent('failed')
    onFailed(job: ProcessableJob | undefined, error: Error): void {
        this.logger.warn(
            { jobId: job?.id, attemptsMade: job?.attemptsMade ?? 0, errorName: error.name },
            'Screening step failed',
        );
    }

    private async step(screeningId: string, isFinalAttempt: boolean): Promise<void> {
        try {
            await this.runStep.execute({ screeningId });
        } catch (error: unknown) {
            if (!isFinalAttempt) throw error;
            this.logger.error({ screeningId, err: error }, 'Screening step out of attempts');
            await this.failInternal(screeningId);
        }
    }

    private async failInternal(screeningId: string): Promise<void> {
        const screening = await this.screenings.findById(screeningId);
        if (screening === null) return;
        // Уже завершённая задача: итог мог не уйти, повторная отправка идемпотентна по dedupKey.
        if (!screening.isFinished) {
            screening.fail('internal', this.clock.now());
            if (!(await this.screenings.save(screening))) return;
        }
        const top = await this.evaluations.topWritten(screeningId, SUMMARY_TOP_LIMIT);
        await this.notifier.finished(screening, top);
    }
}
