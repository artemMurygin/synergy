import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { VocalAiSettings } from '../config/vocal-ai-settings';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID_PREFIX = 'vocal-ai-sync';
const MINUTE_MS = 60_000;

@Injectable()
export class VocalAiSyncScheduler implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_SYNC) private readonly queue: Queue,
        private readonly settings: VocalAiSettings,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        const {
            projectIds,
            syncIntervalMinutes: intervalMinutes,
            syncAttempts: attempts,
            syncBackoffMs: backoffMs,
        } = this.settings;

        await this.removeStaleSchedulers(projectIds);

        for (const projectId of projectIds) {
            await this.queue.upsertJobScheduler(
                `${SCHEDULER_ID_PREFIX}:${projectId}`,
                { every: intervalMinutes * MINUTE_MS },
                {
                    name: JOB_NAMES.SYNC_PROJECT_CALLS,
                    data: { projectId },
                    opts: {
                        attempts,
                        backoff: {
                            type: 'exponential',
                            delay: backoffMs,
                        },
                    },
                },
            );
        }
    }

    /** Removes schedulers of projects no longer in `projectIds` so a rolled-back rollout actually stops. */
    private async removeStaleSchedulers(projectIds: readonly string[]): Promise<void> {
        const expectedIds = new Set(
            projectIds.map((projectId) => `${SCHEDULER_ID_PREFIX}:${projectId}`),
        );
        const existingSchedulers = await this.queue.getJobSchedulers();
        for (const scheduler of existingSchedulers) {
            const isOwnScheduler = scheduler.key.startsWith(`${SCHEDULER_ID_PREFIX}:`);
            if (isOwnScheduler && !expectedIds.has(scheduler.key)) {
                await this.queue.removeJobScheduler(scheduler.key);
            }
        }
    }
}
