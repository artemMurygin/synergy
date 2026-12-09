import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { RequestContext } from '../../../../shared/context/request-context';
import { ScreeningQueuePort } from '../../domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';
import {
    SCREENING_QUEUE_NAME,
    SCREENING_STEP_ATTEMPTS,
    SCREENING_STEP_BACKOFF_MS,
    SCREENING_STEP_JOB_NAME,
    screeningStepJobId,
    type ScreeningStepJobData,
} from './screening-queue.constants';

/** Шаги задачи как последовательные job'ы; id = задача + страница курсора, повторная постановка идемпотентна. */
@Injectable()
export class BullmqScreeningQueue extends ScreeningQueuePort {
    constructor(
        @InjectQueue(SCREENING_QUEUE_NAME) private readonly queue: Queue,
        private readonly screenings: ScreeningRepositoryPort,
    ) {
        super();
    }

    // BullMQ при существующем `jobId` возвращает прежний job, ошибки нет.
    async enqueueStep(screeningId: string, delayMs?: number): Promise<void> {
        const screening = await this.screenings.findById(screeningId);
        if (screening === null) return;
        const data: ScreeningStepJobData = { screeningId, requestIds: RequestContext.getIds() };
        await this.queue.add(SCREENING_STEP_JOB_NAME, data, {
            jobId: screeningStepJobId(screeningId, screening.cursor.nextPage),
            attempts: SCREENING_STEP_ATTEMPTS,
            backoff: { type: 'exponential', delay: SCREENING_STEP_BACKOFF_MS },
            removeOnComplete: 100,
            removeOnFail: 500,
            ...(delayMs === undefined ? {} : { delay: delayMs }),
        });
    }
}
