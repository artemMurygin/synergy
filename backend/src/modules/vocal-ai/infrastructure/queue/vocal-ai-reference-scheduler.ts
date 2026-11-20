import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import type { Env } from '../../../../shared/config/env.schema';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID = 'vocal-ai-reference';
const TIMEZONE = 'Europe/Moscow';

@Injectable()
export class VocalAiReferenceScheduler implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_REFERENCE) private readonly queue: Queue,
        private readonly config: ConfigService<Env, true>,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        const pattern = this.config.get('VOCAL_AI_REFERENCE_SYNC_CRON', { infer: true });
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { pattern, tz: TIMEZONE },
            { name: JOB_NAMES.SYNC_REFERENCE_DATA, data: {} },
        );
    }
}
