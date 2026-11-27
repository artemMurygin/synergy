import { InjectQueue, OnWorkerEvent, Processor } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import {
    PurgeSiteMonitorDataUseCase,
    type PurgeSiteMonitorDataResult,
} from '../../application/purge-site-monitor-data.use-case';
import { SiteMonitorSettings } from '../../application/ports/site-monitor-settings.port';
import {
    SITE_MONITOR_JOB_NAMES,
    SITE_MONITOR_PURGE_SCHEDULER_ID,
    SITE_MONITOR_QUEUE_NAME,
    SITE_MONITOR_TIME_ZONE,
} from './site-monitor-queue.constants';

/**
 * Ежедневная очистка данных site-monitor. Job scheduler даёт один job на тик на весь кластер;
 * воркер закрывается до пула Postgres (GracefulWorkerHost).
 */
@Injectable()
@Processor(SITE_MONITOR_QUEUE_NAME)
export class SiteMonitorPurgeWorker extends GracefulWorkerHost implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(SITE_MONITOR_QUEUE_NAME) private readonly queue: Queue,
        private readonly purgeData: PurgeSiteMonitorDataUseCase,
        private readonly settings: SiteMonitorSettings,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(SiteMonitorPurgeWorker.name);
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.queue.upsertJobScheduler(
            SITE_MONITOR_PURGE_SCHEDULER_ID,
            { pattern: this.settings.purgeCron, tz: SITE_MONITOR_TIME_ZONE },
            { name: SITE_MONITOR_JOB_NAMES.PURGE, data: {} },
        );
    }

    async process(): Promise<PurgeSiteMonitorDataResult> {
        const result = await this.purgeData.execute({ now: new Date() });
        this.logger.info({ ...result }, 'Site monitor data purged');
        return result;
    }

    @OnWorkerEvent('failed')
    onFailed(_job: unknown, error: Error): void {
        this.logger.error({ err: error }, 'Site monitor purge failed');
    }
}
