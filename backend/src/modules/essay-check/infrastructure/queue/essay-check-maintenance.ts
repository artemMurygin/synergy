import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import {
    ESSAY_CHECK_JOB_NAMES,
    ESSAY_CHECK_PURGE_SCHEDULER_ID,
    ESSAY_CHECK_PURGING,
    ESSAY_CHECK_QUEUE_NAME,
    ESSAY_CHECK_TIME_ZONE,
    type EssayCheckPurging,
} from './essay-check-queue.constants';

export interface EssayCheckMaintenanceConfig {
    ESSAY_CHECK_PURGE_CRON: string;
}

/** Registers the daily purge cron; a job scheduler gives one job per tick across the cluster. */
@Injectable()
export class EssayCheckMaintenance implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(ESSAY_CHECK_QUEUE_NAME) private readonly queue: Queue,
        @Inject(ESSAY_CHECK_PURGING) private readonly purgeChecks: EssayCheckPurging,
        private readonly config: ConfigService<EssayCheckMaintenanceConfig, true>,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(EssayCheckMaintenance.name);
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.queue.upsertJobScheduler(
            ESSAY_CHECK_PURGE_SCHEDULER_ID,
            {
                pattern: this.config.get('ESSAY_CHECK_PURGE_CRON', { infer: true }),
                tz: ESSAY_CHECK_TIME_ZONE,
            },
            { name: ESSAY_CHECK_JOB_NAMES.PURGE, data: {} },
        );
    }

    async purge(): Promise<{ deleted: number; markedFailed: number }> {
        const result = await this.purgeChecks.execute({ now: new Date() });
        this.logger.info(
            { deletedCount: result.deleted, markedFailedCount: result.markedFailed },
            'Essay checks purged',
        );
        return result;
    }
}
