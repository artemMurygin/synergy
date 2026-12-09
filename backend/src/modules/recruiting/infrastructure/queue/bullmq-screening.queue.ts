import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { RequestContext } from '../../../../shared/context/request-context';
import {
    type EnqueueStepOptions,
    ScreeningQueuePort,
} from '../../domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';
import {
    SCREENING_QUEUE_NAME,
    SCREENING_STEP_JOB_NAME,
    screeningStepJobId,
    type ScreeningStepJobData,
} from './screening-queue.constants';
import {
    DEFAULT_SCREENING_QUEUE_SETTINGS,
    SCREENING_QUEUE_SETTINGS,
    type ScreeningQueueSettings,
} from './screening-queue-settings';

/** Шаги задачи как последовательные job'ы; id = задача + страница курсора, повторная постановка идемпотентна. */
@Injectable()
export class BullmqScreeningQueue extends ScreeningQueuePort {
    constructor(
        @InjectQueue(SCREENING_QUEUE_NAME) private readonly queue: Queue,
        private readonly screenings: ScreeningRepositoryPort,
        @Optional()
        @Inject(SCREENING_QUEUE_SETTINGS)
        private readonly settings: ScreeningQueueSettings = DEFAULT_SCREENING_QUEUE_SETTINGS,
    ) {
        super();
    }

    // BullMQ при существующем `jobId` возвращает прежний job, ошибки нет.
    async enqueueStep(
        screeningId: string,
        delayMs?: number,
        options?: EnqueueStepOptions,
    ): Promise<void> {
        const screening = await this.screenings.findById(screeningId);
        if (screening === null) return;
        const data: ScreeningStepJobData = { screeningId, requestIds: RequestContext.getIds() };
        await this.queue.add(SCREENING_STEP_JOB_NAME, data, {
            jobId: screeningStepJobId(screeningId, screening.cursor.nextPage),
            attempts: this.settings.stepAttempts,
            backoff: { type: 'exponential', delay: this.settings.stepBackoffMs },
            // Продолжение задачи идёт перед первыми шагами чужих задач: задачи не чередуются.
            ...(options?.continuation === true ? { lifo: true } : {}),
            removeOnComplete: 100,
            removeOnFail: 500,
            ...(delayMs === undefined ? {} : { delay: delayMs }),
        });
    }
}
