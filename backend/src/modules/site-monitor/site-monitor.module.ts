import { BullModule } from '@nestjs/bullmq';
import { Module, type OnModuleInit } from '@nestjs/common';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { TelegramModule } from '../telegram/telegram.module';
import { CreateRunUploadUseCase } from './application/create-run-upload.use-case';
import { OpenBlockShotUseCase } from './application/open-block-shot.use-case';
import { PublishRunUseCase } from './application/publish-run.use-case';
import { PurgeSiteMonitorDataUseCase } from './application/purge-site-monitor-data.use-case';
import { SendDailyDigestUseCase } from './application/send-daily-digest.use-case';
import { UploadBlockShotUseCase } from './application/upload-block-shot.use-case';
import { registerSiteMonitorEvents } from './contracts/register-site-monitor-events';
import { RUN_PUBLISHED_EVENT_TYPE } from './contracts/run-published.event';
import { DailyDigestRepositoryPort } from './domain/ports/daily-digest-repository.port';
import { ShotStoragePort } from './domain/ports/shot-storage.port';
import { SiteMonitorRunRepositoryPort } from './domain/ports/site-monitor-run-repository.port';
import { SiteMonitorDigestSubscriber } from './infrastructure/outbox/site-monitor-digest.subscriber';
import { SlonikDailyDigestRepository } from './infrastructure/persistence/slonik-daily-digest.repository';
import { SlonikSiteMonitorRunRepository } from './infrastructure/persistence/slonik-site-monitor-run.repository';
import { SITE_MONITOR_QUEUE_NAME } from './infrastructure/queue/site-monitor-queue.constants';
import { SiteMonitorPurgeWorker } from './infrastructure/queue/site-monitor-purge.worker';
import { S3ShotStorage } from './infrastructure/s3/s3-shot-storage';
import { SiteMonitorIngestGuard } from './interface/http/site-monitor-ingest.guard';
import { SiteMonitorIngestController } from './interface/http/site-monitor-ingest.controller';
import { SiteMonitorReportsController } from './interface/http/site-monitor-reports.controller';
import { SiteMonitorShotsController } from './interface/http/site-monitor-shots.controller';
import { registerSiteMonitorErrorStatuses } from './interface/site-monitor-error-status';
import { SiteMonitorReadModule } from './site-monitor-read.module';

const COMPLETED_RETENTION_COUNT = 30;
const FAILED_RETENTION_COUNT = 100;

// Порядок контроллеров важен: ingest/* и shots/* должны идти до runs/:date.
@Module({
    imports: [
        PostgresModule,
        AuthModule,
        FilesModule,
        SiteMonitorReadModule,
        TelegramModule,
        BullModule.registerQueueAsync({
            name: SITE_MONITOR_QUEUE_NAME,
            useFactory: () => ({
                defaultJobOptions: {
                    removeOnComplete: COMPLETED_RETENTION_COUNT,
                    removeOnFail: FAILED_RETENTION_COUNT,
                },
            }),
        }),
    ],
    controllers: [
        SiteMonitorIngestController,
        SiteMonitorShotsController,
        SiteMonitorReportsController,
    ],
    providers: [
        CreateRunUploadUseCase,
        UploadBlockShotUseCase,
        PublishRunUseCase,
        OpenBlockShotUseCase,
        SendDailyDigestUseCase,
        PurgeSiteMonitorDataUseCase,
        SiteMonitorIngestGuard,
        SiteMonitorDigestSubscriber,
        SiteMonitorPurgeWorker,
        { provide: SiteMonitorRunRepositoryPort, useClass: SlonikSiteMonitorRunRepository },
        { provide: DailyDigestRepositoryPort, useClass: SlonikDailyDigestRepository },
        { provide: ShotStoragePort, useClass: S3ShotStorage },
    ],
})
export class SiteMonitorModule implements OnModuleInit {
    constructor(
        private readonly events: DomainEventRegistry,
        private readonly digestSubscriber: SiteMonitorDigestSubscriber,
    ) {}

    onModuleInit(): void {
        registerSiteMonitorErrorStatuses();
        registerSiteMonitorEvents(this.events);
        this.events.subscribe(RUN_PUBLISHED_EVENT_TYPE, this.digestSubscriber);
    }
}
