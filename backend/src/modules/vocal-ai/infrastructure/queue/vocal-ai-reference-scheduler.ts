import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { VocalAiSettings } from '../config/vocal-ai-settings';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID = 'vocal-ai-reference';
const TIMEZONE = 'Europe/Moscow';

@Injectable()
export class VocalAiReferenceScheduler implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_REFERENCE) private readonly queue: Queue,
        private readonly settings: VocalAiSettings,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        const pattern = this.settings.referenceSyncCron;
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { pattern, tz: TIMEZONE },
            { name: JOB_NAMES.SYNC_REFERENCE_DATA, data: {} },
        );
    }
}
