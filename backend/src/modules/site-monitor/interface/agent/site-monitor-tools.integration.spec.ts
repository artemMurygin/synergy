/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any -- tool answers are parsed JSON */
import type { RunAnalyticsQueryUseCase } from '../../application/run-analytics-query.use-case';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { CreateRunUploadUseCase } from '../../application/create-run-upload.use-case';
import { GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import { GetPageHistoryUseCase } from '../../application/get-page-history.use-case';
import { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../../application/list-runs.use-case';
import { PublishRunUseCase } from '../../application/publish-run.use-case';
import { SearchChangesInPeriodUseCase } from '../../application/search-changes-in-period.use-case';
import { FixedClock, InMemoryShotStorage, RecordingEvents } from '../../application/test-doubles';
import { UploadBlockShotUseCase } from '../../application/upload-block-shot.use-case';
import { ShotUrlSignerPort, type ShotTokenClaims } from '../../domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';
import { SlonikSiteMonitorReportQuery } from '../../infrastructure/persistence/slonik-site-monitor-report.query';
import { SlonikSiteMonitorRunRepository } from '../../infrastructure/persistence/slonik-site-monitor-run.repository';
import { parseIngestReport } from '../http/ingest.schemas';
import { SITE_MONITOR_CONFIG } from '../../site-monitor.config';
import { createSiteMonitorTools } from './site-monitor-tools';

// Инструменты агента на реальной БД с опубликованной фикстурой прогона 26.11.
// Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
const DAY = '2026-11-26';
const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('data'),
]);

const sample = JSON.parse(
    readFileSync(join(__dirname, '../http/__fixtures__/monitor-report.sample.json'), 'utf8'),
) as Record<string, unknown>;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

class Access extends SiteMonitorAccessPort {
    allowed = true;
    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

class FakeSigner extends ShotUrlSignerPort {
    sign(claims: ShotTokenClaims): string {
        return `token-${claims.blockKey.replace(':', '-')}-${claims.side}`;
    }
    verify(): ShotTokenClaims | null {
        return null;
    }
}

describe.skipIf(adminUrl === undefined)('site-monitor agent tools on a real database', () => {
    const dbName = `sm_tools_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    const access = new Access();
    let tools: ReturnType<typeof createSiteMonitorTools>;
    let priceCardId = '';

    async function call(name: keyof typeof tools, input: unknown): Promise<any> {
        const result = await (tools[name] as { invoke(i: unknown): Promise<unknown> }).invoke(
            input,
        );
        return JSON.parse(typeof result === 'string' ? result : JSON.stringify(result));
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

        const upload = new CreateRunUploadUseCase(runs, clock);
        const plan = await upload.execute({ report: parseIngestReport(sample) });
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

        const query = new SlonikSiteMonitorReportQuery(transactions);
        const settings = SITE_MONITOR_CONFIG.forProfile('development');
        tools = createSiteMonitorTools(
            {
                listRuns: new ListRunsUseCase(access, query, settings),
                getRunOverview: new GetRunOverviewUseCase(access, query),
                searchChanges: new SearchChangesInPeriodUseCase(access, query, settings),
                getChangeCard: new GetChangeCardUseCase(
                    access,
                    query,
                    new FakeSigner(),
                    clock,
                    settings,
                ),
                listAddedPages: new ListAddedPagesUseCase(access, query),
                listRemovedPages: new ListRemovedPagesUseCase(access, query),
                runAnalyticsQuery: {} as RunAnalyticsQueryUseCase,
                getPageHistory: new GetPageHistoryUseCase(access, query, settings),
                getReliability: new GetReliabilityUseCase(access, query),
                portalUrl: 'https://portal.test',
                responseMaxChars: 12000,
            },
            AgentRunContext.create({ userId: 'u1', threadId: 't1' }),
        );
        const found = await call('siteMonitorSearchChanges', { from: DAY, to: DAY, q: 'Стало' });
        priceCardId = found.items[0]?.id ?? '';
    }, 60_000);

    afterAll(async () => {
        await client.end();
        await pool.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('finds a substring that exists only in the "after" line', async () => {
        const result = await call('siteMonitorSearchChanges', {
            from: DAY,
            to: DAY,
            q: '120 000',
        });
        expect(result.items).toHaveLength(1);
        expect(result.items[0].title).toBe('Стоимость обучения');
        expect(result.aggregates.byDate).toEqual([{ date: DAY, cards: 1 }]);
        const none = await call('siteMonitorSearchChanges', {
            from: DAY,
            to: DAY,
            q: 'Нет такого',
        });
        expect(none.items).toEqual([]);
    });

    it('returns reportDays of the period', async () => {
        const result = await call('siteMonitorSearchChanges', {
            from: '2026-11-01',
            to: '2026-11-30',
        });
        expect(result.reportDays).toEqual([DAY]);
    });

    it('returns a card with images brought to one shape', async () => {
        expect(priceCardId).not.toBe('');
        const card = await call('siteMonitorGetCard', { date: DAY, cardId: priceCardId });
        const block = card.blocks[0];
        expect(block.images.removed).toEqual({ count: 1, names: ['Судебный пристав'] });
        expect(block.images.added.count).toBe(2);
        expect(block.images.added.names).toEqual(['Риелтор', 'b.webp']);
        expect(JSON.stringify(card)).not.toContain('token-');
        expect(JSON.stringify(card)).not.toContain('CMS-ONLY-MARKER');
    });

    it('returns the history of a page', async () => {
        const result = await call('siteMonitorPageHistory', {
            page: 'https://synergy.ru/about/price',
            from: '2026-11-01',
            to: '2026-11-30',
        });
        expect(result.page).toBe('/about/price');
        expect(result.items.length).toBeGreaterThan(0);
        expect(result.items[0].date).toBe(DAY);
    });

    it('answers access_denied from every tool without the right', async () => {
        access.allowed = false;
        try {
            const calls: [keyof typeof tools, unknown][] = [
                ['siteMonitorListDays', {}],
                ['siteMonitorDaySummary', { date: DAY }],
                ['siteMonitorSearchChanges', { from: DAY, to: DAY }],
                ['siteMonitorGetCard', { date: DAY, cardId: priceCardId }],
                ['siteMonitorPages', { date: DAY, kind: 'added' }],
                ['siteMonitorPageHistory', { page: '/about/price', from: DAY, to: DAY }],
                ['siteMonitorReliability', { date: DAY }],
            ];
            for (const [name, input] of calls) {
                expect(await call(name, input), name).toEqual({ status: 'access_denied' });
            }
        } finally {
            access.allowed = true;
        }
    });
});
