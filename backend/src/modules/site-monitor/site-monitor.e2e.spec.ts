import { SiteMonitorSettings } from './application/ports/site-monitor-settings.port';
import { SITE_MONITOR_CONFIG } from './site-monitor.config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../database/postgres/migrator';
import { TransactionRunner } from '../../database/postgres/transaction-runner';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import { RequestContextMiddleware } from '../../shared/context/request-context.middleware';
import { DomainEventPublisherPort, type DomainEvent } from '../../shared/ddd';
import { configureHttp } from '../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../shared/http/http-exception.filter';
import { AccessTokenService } from '../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../auth/infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from '../auth/interface/auth-error-status';
import { JwtAuthGuard } from '../auth/interface/http/jwt-auth.guard';
import {
    GroupChatMessengerPort,
    type GroupChatMessage,
    type SentGroupChatMessage,
} from '../telegram/contracts/group-chat-messenger';
import { CreateRunUploadUseCase } from './application/create-run-upload.use-case';
import { GetChangeCardUseCase } from './application/get-change-card.use-case';
import { GetReliabilityUseCase } from './application/get-reliability.use-case';
import { GetRunOverviewUseCase } from './application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from './application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from './application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from './application/list-removed-pages.use-case';
import { ListRunsUseCase } from './application/list-runs.use-case';
import { OpenBlockShotUseCase } from './application/open-block-shot.use-case';
import { SiteMonitorDigestSettings } from './application/ports/site-monitor-digest-settings.port';
import { SiteMonitorReportQueryPort } from './application/ports/site-monitor-report-query.port';
import { PublishRunUseCase } from './application/publish-run.use-case';
import { SendDailyDigestUseCase } from './application/send-daily-digest.use-case';
import { FixedClock, InMemoryShotStorage } from './application/test-doubles';
import { UploadBlockShotUseCase } from './application/upload-block-shot.use-case';
import { Clock } from './domain/ports/clock.port';
import { DailyDigestRepositoryPort } from './domain/ports/daily-digest-repository.port';
import { ShotStoragePort } from './domain/ports/shot-storage.port';
import { ShotUrlSignerPort } from './domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from './domain/ports/site-monitor-access.port';
import { SiteMonitorRunRepositoryPort } from './domain/ports/site-monitor-run-repository.port';
import { JwtShotUrlSigner } from './infrastructure/jwt/jwt-shot-url-signer';
import { SiteMonitorDigestSubscriber } from './infrastructure/outbox/site-monitor-digest.subscriber';
import { SlonikDailyDigestRepository } from './infrastructure/persistence/slonik-daily-digest.repository';
import { SlonikSiteMonitorReportQuery } from './infrastructure/persistence/slonik-site-monitor-report.query';
import { SlonikSiteMonitorRunRepository } from './infrastructure/persistence/slonik-site-monitor-run.repository';
import { SiteMonitorIngestController } from './interface/http/site-monitor-ingest.controller';
import { SiteMonitorIngestGuard } from './interface/http/site-monitor-ingest.guard';
import { SiteMonitorReportsController } from './interface/http/site-monitor-reports.controller';
import { SiteMonitorShotsController } from './interface/http/site-monitor-shots.controller';
import { registerSiteMonitorErrorStatuses } from './interface/site-monitor-error-status';

// Сквозной сценарий: приём -> снимки -> публикация -> чтение -> снимок по ссылке -> сводка.
// Реальная PostgreSQL; S3 и Bot API заменены заглушками. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
const INGEST_TOKEN = 'i'.repeat(40);
const READER = 'reader-user';
const OUTSIDER = 'outsider-user';
const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('e2e-shot'),
]);

const sample = JSON.parse(
    readFileSync(join(__dirname, 'interface/http/__fixtures__/monitor-report.sample.json'), 'utf8'),
) as { model: { header: { pages_checked: number } } };

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

class RoleAccess extends SiteMonitorAccessPort {
    async canRead(userId: string): Promise<boolean> {
        return Promise.resolve(userId === READER);
    }
}

class RecordingMessenger extends GroupChatMessengerPort {
    readonly sent: GroupChatMessage[] = [];

    async send(message: GroupChatMessage): Promise<SentGroupChatMessage> {
        this.sent.push(message);
        return Promise.resolve({ messageId: BigInt(this.sent.length) });
    }
}

class Settings extends SiteMonitorDigestSettings {
    readonly chatId = -1001234567890n;

    readonly botConfigured = true;

    readonly portalUrl = 'https://portal.example.com';

    readonly reservationMs = 120_000;
}

/** Копит события публикации; их разбирает подписчик после ответа, как это делает outbox. */
class QueuedEvents extends DomainEventPublisherPort {
    readonly queue: DomainEvent[] = [];

    async publish(events: readonly DomainEvent[]): Promise<void> {
        this.queue.push(...events);
        return Promise.resolve();
    }
}

const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

describe.skipIf(adminUrl === undefined)('site-monitor end to end', () => {
    const dbName = `sm_e2e_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let app: NestExpressApplication;
    let base: string;
    let readerJwt: string;
    let outsiderJwt: string;
    const events = new QueuedEvents();
    const messenger = new RecordingMessenger();
    const storage = new InMemoryShotStorage();
    let subscriber: SiteMonitorDigestSubscriber;

    const ingest = (path: string, init: RequestInit = {}): Promise<Response> => {
        const headers = new Headers(init.headers);
        headers.set('authorization', `Bearer ${INGEST_TOKEN}`);
        return fetch(`${base}/site-monitor/ingest${path}`, { ...init, headers });
    };

    const read = (path: string, jwt = readerJwt): Promise<Response> =>
        fetch(`${base}/site-monitor${path}`, { headers: { authorization: `Bearer ${jwt}` } });

    /** Три шага монитора; возвращает ответ публикации и план снимков. */
    async function runMonitor(model: unknown): Promise<{
        uploadId: string;
        publish: { uploadId: string; date: string; missingShots: number };
        planned: number;
    }> {
        const created = await ingest('/reports', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
            body: gzipSync(JSON.stringify(model)),
        });
        expect(created.status).toBe(201);
        const plan = (await created.json()) as {
            uploadId: string;
            expectedShots: { cardId: string; blockKey: string; side: string }[];
        };
        for (const shot of plan.expectedShots) {
            const put = await ingest(
                `/reports/${plan.uploadId}/shots/${shot.cardId}/${shot.blockKey}/${shot.side}`,
                { method: 'PUT', headers: { 'content-type': 'image/png' }, body: PNG },
            );
            expect(put.status).toBe(204);
        }
        const published = await ingest(`/reports/${plan.uploadId}/publish`, { method: 'POST' });
        expect(published.status).toBe(200);
        return {
            uploadId: plan.uploadId,
            publish: (await published.json()) as {
                uploadId: string;
                date: string;
                missingShots: number;
            },
            planned: plan.expectedShots.length,
        };
    }

    /** Разбор очереди событий: так outbox доставляет их подписчику. */
    async function drainEvents(): Promise<void> {
        const pending = events.queue.splice(0);
        for (const event of pending) await subscriber.handle(event);
    }

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
        const transactions = new TransactionRunner(pool, logger);
        const clock = new FixedClock();

        registerAuthErrorStatuses();
        registerSiteMonitorErrorStatuses();
        const tokens = new JwtAccessTokenService({
            secret: 's'.repeat(40),
            ttlSeconds: 900,
            clock: { now: () => new Date() },
        });
        readerJwt = tokens.sign({ sub: READER, sid: 's1', mcp: false }).token;
        outsiderJwt = tokens.sign({ sub: OUTSIDER, sid: 's2', mcp: false }).token;

        const moduleRef = await Test.createTestingModule({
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
                SendDailyDigestUseCase,
                SiteMonitorIngestGuard,
                { provide: ConfigService, useValue: { get: () => INGEST_TOKEN } },
                { provide: SiteMonitorAccessPort, useClass: RoleAccess },
                {
                    provide: ShotUrlSignerPort,
                    useValue: new JwtShotUrlSigner({ secret: 'k'.repeat(40), clock }),
                },
                { provide: Clock, useValue: clock },
                {
                    provide: SiteMonitorSettings,
                    useValue: SITE_MONITOR_CONFIG.forProfile('development'),
                },
                { provide: TransactionRunnerPort, useValue: transactions },
                { provide: SiteMonitorReportQueryPort, useClass: SlonikSiteMonitorReportQuery },
                { provide: SiteMonitorRunRepositoryPort, useClass: SlonikSiteMonitorRunRepository },
                { provide: DailyDigestRepositoryPort, useClass: SlonikDailyDigestRepository },
                { provide: ShotStoragePort, useValue: storage },
                { provide: DomainEventPublisherPort, useValue: events },
                { provide: GroupChatMessengerPort, useValue: messenger },
                { provide: SiteMonitorDigestSettings, useClass: Settings },
                { provide: AccessTokenService, useValue: tokens },
                { provide: APP_GUARD, useClass: JwtAuthGuard },
                { provide: APP_FILTER, useClass: HttpExceptionFilter },
                { provide: PinoLogger, useValue: silent },
            ],
        }).compile();
        app = moduleRef.createNestApplication<NestExpressApplication>();
        app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
        configureHttp(app, { allowedOrigins: [] });
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');
        subscriber = new SiteMonitorDigestSubscriber(app.get(SendDailyDigestUseCase));
    }, 60_000);

    afterAll(async () => {
        await app.close();
        await client.end();
        await pool.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('accepts the monitor report, publishes it and sends one digest to the group', async () => {
        const first = await runMonitor(sample);
        expect(first.planned).toBeGreaterThan(0);
        expect(first.publish).toMatchObject({ uploadId: first.uploadId, date: '2026-11-26' });
        expect(first.publish.missingShots).toBe(0);

        // Черновик не виден чтению до публикации, после неё день открывается без обращения к монитору.
        const overview = await read('/runs/2026-11-26');
        expect(overview.status).toBe(200);
        expect(await overview.json()).toMatchObject({
            date: '2026-11-26',
            pagesChecked: sample.model.header.pages_checked,
        });

        await drainEvents();
        expect(messenger.sent).toHaveLength(1);
        expect(messenger.sent[0]?.chatId).toBe(-1001234567890n);
        expect(messenger.sent[0]?.html).toContain(
            'https://portal.example.com/site-monitor/2026-11-26',
        );
    });

    it('lets only an employee with site_monitor.read read the day', async () => {
        const anonymous = await fetch(`${base}/site-monitor/runs/latest`);
        expect(anonymous.status).toBe(401);
        const denied = await read('/runs/latest', outsiderJwt);
        expect(denied.status).toBe(403);
        const list = await read('/runs/latest/cards');
        expect(list.status).toBe(200);
        const { items, total } = (await list.json()) as { items: { id: string }[]; total: number };
        expect(total).toBeGreaterThan(0);
        expect(items.length).toBeGreaterThan(0);
        const deniedCard = await read(`/runs/latest/cards/${items[0]?.id ?? ''}`, outsiderJwt);
        expect(deniedCard.status).toBe(403);
    });

    it('opens a block screenshot by the signed link without a login', async () => {
        const list = (await (await read('/runs/latest/cards')).json()) as {
            items: { id: string }[];
        };
        let url: string | undefined;
        for (const item of list.items) {
            const card = (await (await read(`/runs/latest/cards/${item.id}`)).json()) as {
                blocks: { shots: { old: { url?: string } | null; new: { url?: string } | null } }[];
            };
            url = card.blocks
                .flatMap((block) => [block.shots.old, block.shots.new])
                .find((shot) => shot?.url !== undefined)?.url;
            if (url !== undefined) break;
        }
        expect(url).toBeDefined();

        const shot = await fetch(`${base}${url ?? ''}`);
        expect(shot.status).toBe(200);
        expect(shot.headers.get('content-type')).toBe('image/png');
        expect(shot.headers.get('cache-control')).toBe('private, max-age=3600');
        expect(Buffer.from(await shot.arrayBuffer()).equals(PNG)).toBe(true);

        const forged = await fetch(`${base}/site-monitor/shots/not-a-token`);
        expect(forged.status).toBe(404);
    });

    it('replaces the data of the same day on resubmission and sends no second digest', async () => {
        const changed = structuredClone(sample);
        changed.model.header.pages_checked = 20_000;
        const second = await runMonitor(changed);
        expect(second.publish.date).toBe('2026-11-26');

        const overview = (await (await read('/runs/2026-11-26')).json()) as {
            pagesChecked: number;
        };
        expect(overview.pagesChecked).toBe(20_000);
        const { items } = (await (await read('/runs')).json()) as { items: { date: string }[] };
        expect(items.filter((item) => item.date === '2026-11-26')).toHaveLength(1);

        await drainEvents();
        expect(messenger.sent).toHaveLength(1);

        // Повторная публикация того же прогона идемпотентна и тоже не шлёт сводку.
        const again = await ingest(`/reports/${second.uploadId}/publish`, { method: 'POST' });
        expect(again.status).toBe(200);
        await drainEvents();
        expect(messenger.sent).toHaveLength(1);
    });
});
