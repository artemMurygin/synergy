import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { RequestContext } from '../../../../shared/context/request-context';
import type { EssayCheckQueue } from '../../domain/ports/essay-check-queue.port';
import {
    ESSAY_CHECK_ATTEMPTS,
    ESSAY_CHECK_BACKOFF_MS,
    ESSAY_CHECK_JOB_NAMES,
    ESSAY_CHECK_QUEUE_NAME,
    type EssayCheckJobData,
} from './essay-check-queue.constants';

@Injectable()
export class BullmqEssayCheckQueue implements EssayCheckQueue {
    constructor(@InjectQueue(ESSAY_CHECK_QUEUE_NAME) private readonly queue: Queue) {}

    async enqueue(checkId: string): Promise<void> {
        const data: EssayCheckJobData = { checkId, requestIds: RequestContext.getIds() };
        await this.queue.add(ESSAY_CHECK_JOB_NAMES.CHECK_ESSAY, data, {
            jobId: checkId,
            attempts: ESSAY_CHECK_ATTEMPTS,
            backoff: { type: 'fixed', delay: ESSAY_CHECK_BACKOFF_MS },
            removeOnComplete: true,
            removeOnFail: 500,
        });
    }
}
