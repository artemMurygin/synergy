import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { AUDIT_AGENT_CONFIG } from '../../audit-agent.config';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID = 'deal-sync';
const MINUTE_MS = 60_000;

@Injectable()
export class DealSyncScheduler implements OnApplicationBootstrap {
    constructor(@InjectQueue(QUEUE_NAMES.DEAL_SYNC) private readonly queue: Queue) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        const { intervalMinutes, attempts, backoffMs } = AUDIT_AGENT_CONFIG.base.dealSync;
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { every: intervalMinutes * MINUTE_MS },
            {
                name: JOB_NAMES.SYNC_DEALS,
                data: {},
                opts: {
                    attempts: attempts,
                    backoff: {
                        type: 'exponential',
                        delay: backoffMs,
                    },
                },
            },
        );
    }
}
