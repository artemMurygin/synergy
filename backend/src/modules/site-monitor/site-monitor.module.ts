import { BullModule } from '@nestjs/bullmq';
import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configProfile } from '../../shared/config/config-profile';
import type { Env } from '../../shared/config/env.schema';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { TelegramModule } from '../telegram/telegram.module';
import { CreateRunUploadUseCase } from './application/create-run-upload.use-case';
import { GetChangeCardUseCase } from './application/get-change-card.use-case';
import { GetPageHistoryUseCase } from './application/get-page-history.use-case';
import { GetReliabilityUseCase } from './application/get-reliability.use-case';
import { GetRunOverviewUseCase } from './application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from './application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from './application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from './application/list-removed-pages.use-case';
import { ListRunsUseCase } from './application/list-runs.use-case';
import { OpenBlockShotUseCase } from './application/open-block-shot.use-case';
import { SiteMonitorDigestSettings } from './application/ports/site-monitor-digest-settings.port';
import { SiteMonitorReportQueryPort } from './application/ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './application/ports/site-monitor-settings.port';
import { PublishRunUseCase } from './application/publish-run.use-case';
import { PurgeSiteMonitorDataUseCase } from './application/purge-site-monitor-data.use-case';
import { SearchChangesInPeriodUseCase } from './application/search-changes-in-period.use-case';
import { SendDailyDigestUseCase } from './application/send-daily-digest.use-case';
import { UploadBlockShotUseCase } from './application/upload-block-shot.use-case';
import { registerSiteMonitorEvents } from './contracts/register-site-monitor-events';
import { RUN_PUBLISHED_EVENT_TYPE } from './contracts/run-published.event';
import { Clock } from './domain/ports/clock.port';
import { DailyDigestRepositoryPort } from './domain/ports/daily-digest-repository.port';
import { ShotStoragePort } from './domain/ports/shot-storage.port';
import { ShotUrlSignerPort } from './domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from './domain/ports/site-monitor-access.port';
import { SiteMonitorRunRepositoryPort } from './domain/ports/site-monitor-run-repository.port';
import { AccessScopeSiteMonitorAccess } from './infrastructure/auth/access-scope-site-monitor-access';
import { EnvSiteMonitorDigestSettings } from './infrastructure/env-site-monitor-digest-settings';
import { JwtShotUrlSigner } from './infrastructure/jwt/jwt-shot-url-signer';
import { SiteMonitorDigestSubscriber } from './infrastructure/outbox/site-monitor-digest.subscriber';
import { SlonikDailyDigestRepository } from './infrastructure/persistence/slonik-daily-digest.repository';
import { SlonikSiteMonitorReportQuery } from './infrastructure/persistence/slonik-site-monitor-report.query';
import { SlonikSiteMonitorRunRepository } from './infrastructure/persistence/slonik-site-monitor-run.repository';
import { SITE_MONITOR_QUEUE_NAME } from './infrastructure/queue/site-monitor-queue.constants';
import { SiteMonitorPurgeWorker } from './infrastructure/queue/site-monitor-purge.worker';
import { S3ShotStorage } from './infrastructure/s3/s3-shot-storage';
import { SystemClock } from './infrastructure/system-clock';
import { SiteMonitorIngestGuard } from './interface/http/site-monitor-ingest.guard';
import { SiteMonitorIngestController } from './interface/http/site-monitor-ingest.controller';
import { SiteMonitorReportsController } from './interface/http/site-monitor-reports.controller';
import { SiteMonitorShotsController } from './interface/http/site-monitor-shots.controller';
import { registerSiteMonitorErrorStatuses } from './interface/site-monitor-error-status';
import { SITE_MONITOR_CONFIG } from './site-monitor.config';

const COMPLETED_RETENTION_COUNT = 30;
const FAILED_RETENTION_COUNT = 100;

// Порядок контроллеров важен: ingest/* и shots/* должны идти до runs/:date.
@Module({
    imports: [
        PostgresModule,
        AuthModule,
        FilesModule,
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
        ListRunsUseCase,
        GetRunOverviewUseCase,
        ListChangeCardsUseCase,
        GetChangeCardUseCase,
        ListAddedPagesUseCase,
        ListRemovedPagesUseCase,
        GetReliabilityUseCase,
        OpenBlockShotUseCase,
        SearchChangesInPeriodUseCase,
        GetPageHistoryUseCase,
        SendDailyDigestUseCase,
        PurgeSiteMonitorDataUseCase,
        SiteMonitorIngestGuard,
        SiteMonitorDigestSubscriber,
        SiteMonitorPurgeWorker,
        EnvSiteMonitorDigestSettings,
        { provide: SiteMonitorDigestSettings, useExisting: EnvSiteMonitorDigestSettings },
        { provide: SiteMonitorRunRepositoryPort, useClass: SlonikSiteMonitorRunRepository },
        { provide: DailyDigestRepositoryPort, useClass: SlonikDailyDigestRepository },
        { provide: SiteMonitorReportQueryPort, useClass: SlonikSiteMonitorReportQuery },
        { provide: ShotStoragePort, useClass: S3ShotStorage },
        { provide: SiteMonitorAccessPort, useClass: AccessScopeSiteMonitorAccess },
        { provide: Clock, useClass: SystemClock },
        {
            provide: SiteMonitorSettings,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): SiteMonitorSettings =>
                SITE_MONITOR_CONFIG.forProfile(configProfile(config)),
        },
        {
            provide: ShotUrlSignerPort,
            inject: [ConfigService, Clock],
            useFactory: (config: ConfigService, clock: Clock): ShotUrlSignerPort => {
                // Секрет обязателен в production; вне него без секрета токены не подписываются.
                const secret: unknown = config.get('SITE_MONITOR_SHOT_URL_SECRET');
                return new JwtShotUrlSigner({
                    secret: typeof secret === 'string' ? secret : '',
                    clock,
                });
            },
        },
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
