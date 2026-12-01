import { SiteMonitorSettings } from '../../application/ports/site-monitor-settings.port';
import { SITE_MONITOR_CONFIG } from '../../site-monitor.config';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { DomainEventPublisherPort } from '../../../../shared/ddd';
import { configureHttp } from '../../../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { AccessTokenService } from '../../../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../../../auth/infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from '../../../auth/interface/auth-error-status';
import { JwtAuthGuard } from '../../../auth/interface/http/jwt-auth.guard';
import { CreateRunUploadUseCase } from '../../application/create-run-upload.use-case';
import { GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from '../../application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../../application/list-runs.use-case';
import { SiteMonitorReportQueryPort } from '../../application/ports/site-monitor-report-query.port';
import { FixedClock, InMemoryShotStorage, RecordingEvents } from '../../application/test-doubles';
import { PublishRunUseCase } from '../../application/publish-run.use-case';
import { UploadBlockShotUseCase } from '../../application/upload-block-shot.use-case';
import { Clock } from '../../domain/ports/clock.port';
import { ShotStoragePort } from '../../domain/ports/shot-storage.port';
import { ShotUrlSignerPort, type ShotTokenClaims } from '../../domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';
import { SiteMonitorRunRepositoryPort } from '../../domain/ports/site-monitor-run-repository.port';
import { SlonikSiteMonitorReportQuery } from '../../infrastructure/persistence/slonik-site-monitor-report.query';
import { SlonikSiteMonitorRunRepository } from '../../infrastructure/persistence/slonik-site-monitor-run.repository';
import { registerSiteMonitorErrorStatuses } from '../site-monitor-error-status';
import { parseIngestReport } from './ingest.schemas';
import { SiteMonitorReportsController } from './site-monitor-reports.controller';

// Контракт фронт—бэк для чтения отчётов монитора: ответы на урезанной фикстуре прогона 26.11
// записываются в портал (UPDATE_CONTRACT=1), портал разбирает их своими Zod-схемами.
// Нужна PostgreSQL: без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
const CONTRACT_DIR = resolve(process.cwd(), '../portal/src/test/contract');
const FIXED_RUN_ID = '00000000-0000-4000-8000-000000000001';
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('data'),
]);

const sample = JSON.parse(
    readFileSync(join(__dirname, '__fixtures__/monitor-report.sample.json'), 'utf8'),
) as Record<string, unknown>;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

class AllowAll extends SiteMonitorAccessPort {
    async canRead(): Promise<boolean> {
        return Promise.resolve(true);
    }
}

/** Детерминированный токен: настоящий JWT менялся бы от запуска к запуску. */
class FakeSigner extends ShotUrlSignerPort {
    sign(claims: ShotTokenClaims): string {
        return `token-${claims.blockKey.replace(':', '-')}-${claims.side}`;
    }

    verify(): ShotTokenClaims | null {
        return null;
    }
}

const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

function check(file: string, actual: unknown): void {
    const path = resolve(CONTRACT_DIR, file);
    if (process.env.UPDATE_CONTRACT === '1') {
        writeFileSync(path, `${JSON.stringify(actual, null, 2)}\n`);
    }
    expect(existsSync(path), `${file} missing: run with UPDATE_CONTRACT=1`).toBe(true);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(actual);
}

describe.skipIf(adminUrl === undefined)('site-monitor read contract', () => {
    const dbName = `sm_contract_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let app: NestExpressApplication;
    let base: string;
    let jwt: string;

    /** Тело ответа как JSON с подставленным постоянным id прогона. */
    async function getJson(path: string): Promise<unknown> {
        const response = await fetch(`${base}/site-monitor${path}`, {
            headers: { authorization: `Bearer ${jwt}` },
        });
        expect(response.status).toBe(200);
        return JSON.parse((await response.text()).replace(UUID_PATTERN, FIXED_RUN_ID));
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
        const storage = new InMemoryShotStorage();
        const runs = new SlonikSiteMonitorRunRepository(transactions);
        const clock = new FixedClock();

        // Приём фикстуры: черновик, снимки по плану, публикация.
        const upload = new CreateRunUploadUseCase(runs, clock);
        const plan = await upload.execute({
            report: parseIngestReport(sample),
        });
        const shots = new UploadBlockShotUseCase(runs, storage);
        for (const shot of plan.expectedShots) {
            await shots.execute({
                uploadId: plan.uploadId,
                cardKey: shot.cardId,
                blockKey: shot.blockKey,
                side: shot.side,
                body: Readable.from([PNG]),
            });
        }
        await new PublishRunUseCase(
            runs,
            storage,
            transactions,
            new RecordingEvents(),
            clock,
            logger,
        ).execute({ uploadId: plan.uploadId });

        registerAuthErrorStatuses();
        registerSiteMonitorErrorStatuses();
        const tokens = new JwtAccessTokenService({
            secret: 's'.repeat(40),
            ttlSeconds: 900,
            clock: { now: () => new Date() },
        });
        jwt = tokens.sign({ sub: 'u1', sid: 's1', mcp: false }).token;
        const moduleRef = await Test.createTestingModule({
            controllers: [SiteMonitorReportsController],
            providers: [
                ListRunsUseCase,
                GetRunOverviewUseCase,
                ListChangeCardsUseCase,
                GetChangeCardUseCase,
                ListAddedPagesUseCase,
                ListRemovedPagesUseCase,
                GetReliabilityUseCase,
                { provide: SiteMonitorAccessPort, useClass: AllowAll },
                { provide: ShotUrlSignerPort, useClass: FakeSigner },
                { provide: Clock, useValue: clock },
                {
                    provide: SiteMonitorSettings,
                    useValue: SITE_MONITOR_CONFIG.forProfile('development'),
                },
                { provide: TransactionRunnerPort, useValue: transactions },
                { provide: SiteMonitorReportQueryPort, useClass: SlonikSiteMonitorReportQuery },
                { provide: SiteMonitorRunRepositoryPort, useValue: runs },
                { provide: ShotStoragePort, useValue: storage },
                { provide: DomainEventPublisherPort, useValue: new RecordingEvents() },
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

    it('runs list', async () => {
        check('site-monitor-runs-response.json', await getJson('/runs'));
    });

    it('run overview', async () => {
        check('site-monitor-overview-response.json', await getJson('/runs/latest'));
    });

    it('cards list and every card detail', async () => {
        const list = (await getJson('/runs/2026-11-26/cards')) as { items: { id: string }[] };
        check('site-monitor-cards-response.json', list);
        const details = [];
        for (const item of list.items) {
            details.push(await getJson(`/runs/2026-11-26/cards/${item.id}`));
        }
        expect(details.length).toBeGreaterThan(0);
        check('site-monitor-card-responses.json', details);
    });

    it('added pages', async () => {
        check('site-monitor-pages-added-response.json', await getJson('/runs/latest/pages-added'));
    });

    it('removed pages', async () => {
        check(
            'site-monitor-pages-removed-response.json',
            await getJson('/runs/latest/pages-removed'),
        );
    });

    it('reliability', async () => {
        check('site-monitor-reliability-response.json', await getJson('/runs/latest/reliability'));
    });
});
