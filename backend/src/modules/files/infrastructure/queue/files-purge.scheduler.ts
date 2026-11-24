import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { FILES_CONFIG } from '../../files.config';
import { FILES_JOB_NAMES, FILES_QUEUE_NAMES } from './files-queue.constants';

const SCHEDULER_ID = 'files-purge';
const TIME_ZONE = 'Europe/Moscow';

/** Ежедневная очистка; job scheduler даёт один job на тик на весь кластер. */
@Injectable()
export class FilesPurgeScheduler implements OnApplicationBootstrap {
    constructor(@InjectQueue(FILES_QUEUE_NAMES.MAINTENANCE) private readonly queue: Queue) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { pattern: FILES_CONFIG.base.purgeCron, tz: TIME_ZONE },
            { name: FILES_JOB_NAMES.PURGE_EXPIRED, data: {} },
        );
    }
}
