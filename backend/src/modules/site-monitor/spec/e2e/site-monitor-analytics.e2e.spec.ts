/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any -- tool answers are parsed JSON */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { CreateRunUploadUseCase } from '../../application/create-run-upload.use-case';
import { PublishRunUseCase } from '../../application/publish-run.use-case';
import { RunAnalyticsQueryUseCase } from '../../application/run-analytics-query.use-case';
import { FixedClock, InMemoryShotStorage, RecordingEvents } from '../../application/test-doubles';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';
import { SqlQueryGuard } from '../../infrastructure/analytics/sql-query-guard';
import { SiteMonitorAnalyticsQuery } from '../../infrastructure/persistence/site-monitor-analytics.query';
import { SlonikSiteMonitorRunRepository } from '../../infrastructure/persistence/slonik-site-monitor-run.repository';
import { parseIngestReport } from '../../interface/http/ingest.schemas';
import {
    createSiteMonitorTools,
    type SiteMonitorToolsDeps,
} from '../../interface/agent/site-monitor-tools';
import { SITE_MONITOR_CONFIG } from '../../site-monitor.config';

// Сквозной сценарий аналитического запроса: три опубликованных дня, инструмент `site_monitor_query`
// на реальной БД с представлениями sm_* (миграция 064). Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
const READER = 'reader-user';
const OUTSIDER = 'outsider-user';
const BIG_BLOCKS = 224;

const sample = JSON.parse(
    readFileSync(
        join(__dirname, '../../interface/http/__fixtures__/monitor-report.sample.json'),
        'utf8',
    ),
) as { model: any; descriptions: any; screenshots: any };

class RoleAccess extends SiteMonitorAccessPort {
    async canRead(userId: string): Promise<boolean> {
        return Promise.resolve(userId === READER);
    }
}

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

function block(index: number): Record<string, unknown> {
    const n = String(index);
    return blockOf(index, n);
}

function blockOf(index: number, n: string): Record<string, unknown> {
    return {
        key: `changed:${n}`,
        kind: 'changed',
        title: `Блок ${n}`,
        heading: `Заголовок ${n}`,
        label: 'Текст',
        textDiff: { removed_lines: [`было ${n}`], added_lines: [`стало ${n}`] },
        lines: 2,
        preview: null,
        textLines: null,
        links: null,
        images: null,
    };
}

function cardKey(name: string): string {
    return createHash('sha256').update(name).digest('hex');
}

function card(name: string, path: string, blocks: number): Record<string, unknown> {
    return {
        id: cardKey(name),
        title: `Карточка ${path}`,
        tag: 'изменён текст',
        section: path,
        size: blocks,
        urls: [{ url: `https://synergy.ru${path}`, title: path }],
        meta: [],
        outside: null,
        blocks: Array.from({ length: blocks }, (_, i) => block(i)),
    };
}

/** Отчёт дня без снимков: план загрузки пуст, публикация сразу. */
function report(date: string, oldDate: string, cards: Record<string, unknown>[]): unknown {
    const descriptions: Record<string, unknown> = {};
    for (const c of cards) {
        descriptions[c.id as string] = {
            summary: `Итог ${c.id as string}`,
            tag: c.tag,
            source: 'model',
        };
    }
    return {
        schemaVersion: 1,
        model: {
            ...sample.model,
            header: { ...sample.model.header, date, old_date: oldDate, cards: cards.length },
            cards,
            added: [],
            removed: [],
        },
        descriptions,
        screenshots: {},
    };
}

describe.skipIf(adminUrl === undefined)('site-monitor analytics end to end', () => {
    const dbName = `sm_an_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let analyticsPool: DatabasePool;
    let tools: ReturnType<typeof createSiteMonitorTools>;
    let outsiderTools: ReturnType<typeof createSiteMonitorTools>;

    async function call(
        target: ReturnType<typeof createSiteMonitorTools>,
        sqlText: string,
    ): Promise<any> {
        const result = await target.siteMonitorQuery.invoke({ sql: sqlText });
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
        analyticsPool = await createPool(dbUrl, { maximumPoolSize: 2 });
        const logger = {
            setContext: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined,
            debug: () => undefined,
        } as unknown as PinoLogger;
        const transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        const storage = new InMemoryShotStorage();
        const runs = new SlonikSiteMonitorRunRepository(transactions);
        const clock = new FixedClock();
        const upload = new CreateRunUploadUseCase(runs, clock);
        const publish = new PublishRunUseCase(
            runs,
            storage,
            transactions,
            new RecordingEvents(),
            clock,
            logger,
        );

        // /about/price меняется в двух днях; /big-page - один раз, карточкой на 224 блока.
        const days = [
            report('2026-11-24', '2026-11-23', [card('c-price-1', '/about/price', 1)]),
            report('2026-11-25', '2026-11-24', [
                card('c-price-2', '/about/price', 2),
                card('c-big', '/big-page', BIG_BLOCKS),
            ]),
            report('2026-11-26', '2026-11-25', [card('c-news', '/news', 1)]),
        ];
        for (const day of days) {
            const plan = await upload.execute({ report: parseIngestReport(day) });
            expect(plan.expectedShots).toHaveLength(0);
            await publish.execute({ uploadId: plan.uploadId });
        }

        const settings = SITE_MONITOR_CONFIG.forProfile('development');
        const useCase = new RunAnalyticsQueryUseCase(
            new RoleAccess(),
            new SqlQueryGuard(),
            new SiteMonitorAnalyticsQuery(analyticsPool),
            settings,
            logger,
        );
        const deps = {
            runAnalyticsQuery: useCase,
            portalUrl: null,
            responseMaxChars: 12000,
        } as unknown as SiteMonitorToolsDeps;
        tools = createSiteMonitorTools(
            deps,
            AgentRunContext.create({ userId: READER, threadId: 't1' }),
        );
        outsiderTools = createSiteMonitorTools(
            deps,
            AgentRunContext.create({ userId: OUTSIDER, threadId: 't2' }),
        );
    }, 60_000);

    afterAll(async () => {
        await analyticsPool.end();
        await client.end();
        await pool.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('returns the page that changed in two days first (recipe: top pages by number of days)', async () => {
        const result = await call(
            tools,
            `SELECT path, count(DISTINCT date) AS days, count(*) AS cards
             FROM sm_card_pages GROUP BY path ORDER BY days DESC, path LIMIT 10`,
        );
        expect(result.columns).toEqual(['path', 'days', 'cards']);
        expect(result.rows[0]).toEqual(['/about/price', 2, 2]);
        expect(result.rows).toContainEqual(['/big-page', 1, 1]);
        expect(result.truncated).toBe(false);
    });

    it('reports edit_size of the big card as one edit, not as days', async () => {
        const result = await call(
            tools,
            `SELECT card_key, edit_size FROM sm_cards WHERE title LIKE '%big-page%'`,
        );
        expect(result.rows).toEqual([[cardKey('c-big'), BIG_BLOCKS]]);
    });

    it('turns a query to a table outside sm_* into query_error', async () => {
        const result = await call(tools, 'SELECT * FROM auth_users');
        expect(result.status).toBe('query_error');
        expect(result.message).toContain('auth_users');
    });

    it('denies a user without site_monitor.read', async () => {
        const result = await call(outsiderTools, 'SELECT count(*) FROM sm_days');
        expect(result).toEqual({ status: 'access_denied' });
    });
});
