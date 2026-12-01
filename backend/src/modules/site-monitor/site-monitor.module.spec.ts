import { PATH_METADATA } from '@nestjs/common/constants';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { TelegramModule } from '../telegram/telegram.module';
import { ShotStoragePort } from './domain/ports/shot-storage.port';
import { RUN_PUBLISHED_EVENT_TYPE } from './contracts/run-published.event';
import { SiteMonitorDigestSubscriber } from './infrastructure/outbox/site-monitor-digest.subscriber';
import { SiteMonitorPurgeWorker } from './infrastructure/queue/site-monitor-purge.worker';
import { SiteMonitorIngestController } from './interface/http/site-monitor-ingest.controller';
import { SiteMonitorReportsController } from './interface/http/site-monitor-reports.controller';
import { SiteMonitorShotsController } from './interface/http/site-monitor-shots.controller';
import { SiteMonitorReadModule } from './site-monitor-read.module';
import { SiteMonitorModule } from './site-monitor.module';
import type { SendDailyDigestUseCase } from './application/send-daily-digest.use-case';

const meta = (key: string): unknown[] =>
    (Reflect.getMetadata(key, SiteMonitorModule) as unknown[] | undefined) ?? [];

describe('SiteMonitorModule', () => {
    it('registers the three controllers, ingest and shots before reports', () => {
        const controllers = meta(MODULE_METADATA.CONTROLLERS);

        expect(controllers).toEqual([
            SiteMonitorIngestController,
            SiteMonitorShotsController,
            SiteMonitorReportsController,
        ]);
        expect(
            controllers.map((c) => Reflect.getMetadata(PATH_METADATA, c as object) as string),
        ).toEqual(['site-monitor/ingest', 'site-monitor/shots', 'site-monitor']);
    });

    it('imports the modules that provide object storage, group chat and access scopes', () => {
        expect(meta(MODULE_METADATA.IMPORTS)).toEqual(
            expect.arrayContaining([
                FilesModule,
                TelegramModule,
                AuthModule,
                SiteMonitorReadModule,
            ]),
        );
    });

    it('provides the storage, the digest subscriber and the purge worker', () => {
        const providers = meta(MODULE_METADATA.PROVIDERS);
        const provided = providers.map((p) =>
            typeof p === 'function' ? p : (p as { provide: unknown }).provide,
        );

        expect(provided).toEqual(
            expect.arrayContaining([
                ShotStoragePort,
                SiteMonitorDigestSubscriber,
                SiteMonitorPurgeWorker,
            ]),
        );
    });

    it('registers the run-published event and subscribes the digest on start', () => {
        const registry = new DomainEventRegistry();
        const subscriber = new SiteMonitorDigestSubscriber({} as SendDailyDigestUseCase);

        new SiteMonitorModule(registry, subscriber).onModuleInit();

        expect(registry.findSubscriber(RUN_PUBLISHED_EVENT_TYPE, subscriber.name)).toBe(subscriber);
    });
});
