import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { PG_POOL } from '../../../database/postgres/database.constants';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { AgentRunContext, SITE_MONITOR_AGENT_CAPABILITY } from '../../../shared/agent-capability';
import { AssistantModule } from '../../assistant/assistant.module';
import { AuthModule } from '../../auth/auth.module';
import { ACCESS_SCOPE_RESOLVER } from '../../auth/auth.tokens';
import { TelegramModule } from '../../telegram/telegram.module';
import { GetChangeCardUseCase } from '../application/get-change-card.use-case';
import { GetPageHistoryUseCase } from '../application/get-page-history.use-case';
import { GetReliabilityUseCase } from '../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from '../application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from '../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../application/list-runs.use-case';
import { SearchChangesInPeriodUseCase } from '../application/search-changes-in-period.use-case';
import {
    createSiteMonitorTools,
    type SiteMonitorToolsDeps,
} from '../interface/agent/site-monitor-tools';
import { SiteMonitorAgentCapability } from '../interface/agent/site-monitor-agent.capability';
import { RunAnalyticsQueryUseCase } from '../application/run-analytics-query.use-case';
import { SiteMonitorAnalyticsQueryPort } from '../application/ports/site-monitor-analytics-query.port';
import { SiteMonitorSqlGuardPort } from '../application/ports/site-monitor-sql-guard.port';
import { SqlQueryGuard } from '../infrastructure/analytics/sql-query-guard';
import { SiteMonitorAnalyticsQuery } from '../infrastructure/persistence/site-monitor-analytics.query';
import { SITE_MONITOR_ANALYTICS_POOL } from '../site-monitor.tokens';
import { SITE_MONITOR_AGENT_MODEL, SiteMonitorReadModule } from '../site-monitor-read.module';
import { SiteMonitorModule } from '../site-monitor.module';

type ModuleClass = new (...args: never[]) => unknown;

const importsOf = (module: unknown): ModuleClass[] =>
    (
        (Reflect.getMetadata(MODULE_METADATA.IMPORTS, module as object) as unknown[] | undefined) ??
        []
    ).filter((m): m is ModuleClass => typeof m === 'function');

function reachable(root: ModuleClass): Set<ModuleClass> {
    const seen = new Set<ModuleClass>();
    const visit = (module: ModuleClass): void => {
        for (const next of importsOf(module)) {
            if (!seen.has(next)) {
                seen.add(next);
                visit(next);
            }
        }
    };
    visit(root);
    return seen;
}

const providedTokens = (module: unknown): unknown[] =>
    (
        (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, module as object) as
            unknown[] | undefined) ?? []
    ).map((p) => (typeof p === 'function' ? p : (p as { provide: unknown }).provide));

describe('SiteMonitorReadModule', () => {
    it('does not import TelegramModule or anything that leads back to itself', () => {
        const direct = importsOf(SiteMonitorReadModule);
        const all = reachable(SiteMonitorReadModule);

        expect(direct).not.toContain(TelegramModule);
        expect(all.has(TelegramModule as unknown as ModuleClass)).toBe(false);
        expect(all.has(AssistantModule as unknown as ModuleClass)).toBe(false);
        expect(all.has(SiteMonitorModule as unknown as ModuleClass)).toBe(false);
        expect(all.has(SiteMonitorReadModule as unknown as ModuleClass)).toBe(false);
    });

    it('is imported by SiteMonitorModule and AssistantModule without a cycle through Telegram', () => {
        expect(importsOf(SiteMonitorModule)).toContain(SiteMonitorReadModule);
        expect(importsOf(AssistantModule)).toContain(SiteMonitorReadModule);
        expect(importsOf(AssistantModule)).not.toContain(SiteMonitorModule);
        expect(importsOf(SiteMonitorModule)).toContain(TelegramModule);
        expect(importsOf(SiteMonitorReadModule)).toContain(AuthModule);
        expect(
            reachable(AssistantModule as unknown as ModuleClass).has(
                AssistantModule as unknown as ModuleClass,
            ),
        ).toBe(false);
    });

    it('provides every read use case and the capability, and does not repeat them in SiteMonitorModule', () => {
        const readCases = [
            ListRunsUseCase,
            GetRunOverviewUseCase,
            ListChangeCardsUseCase,
            GetChangeCardUseCase,
            ListAddedPagesUseCase,
            ListRemovedPagesUseCase,
            GetReliabilityUseCase,
            SearchChangesInPeriodUseCase,
            GetPageHistoryUseCase,
        ];
        const provided = providedTokens(SiteMonitorReadModule);
        const exported = Reflect.getMetadata(
            MODULE_METADATA.EXPORTS,
            SiteMonitorReadModule,
        ) as unknown[];

        expect(provided).toEqual(
            expect.arrayContaining([...readCases, SITE_MONITOR_AGENT_CAPABILITY]),
        );
        expect(exported).toEqual(
            expect.arrayContaining([...readCases, SITE_MONITOR_AGENT_CAPABILITY]),
        );
        const duplicated = providedTokens(SiteMonitorModule).filter((t) => provided.includes(t));
        expect(duplicated).toEqual([]);
    });

    it('resolves the capability and the use cases with only database, access scope and config as outside dependencies', async () => {
        const providers = Reflect.getMetadata(
            MODULE_METADATA.PROVIDERS,
            SiteMonitorReadModule,
        ) as unknown[];
        const moduleRef = await Test.createTestingModule({
            providers: [
                ...(providers as never[]),
                { provide: TransactionRunnerPort, useValue: {} },
                { provide: PinoLogger, useValue: { setContext: () => undefined } },
                { provide: SITE_MONITOR_ANALYTICS_POOL, useValue: {} },
                {
                    provide: ACCESS_SCOPE_RESOLVER,
                    useValue: { effective: () => ({ permissions: [] }) },
                },
                {
                    provide: ConfigService,
                    useValue: {
                        get: (key: string): unknown =>
                            key === 'OPENROUTER_API_KEY' ? 'test-key' : undefined,
                    },
                },
            ],
        }).compile();

        expect(moduleRef.get(SITE_MONITOR_AGENT_CAPABILITY)).toBeInstanceOf(
            SiteMonitorAgentCapability,
        );
        const capability = moduleRef.get<SiteMonitorAgentCapability>(SITE_MONITOR_AGENT_CAPABILITY);
        expect(capability.name).toBe('site-monitor');
        expect(capability.mode).toBe('fork');
        expect(moduleRef.get(ListRunsUseCase)).toBeInstanceOf(ListRunsUseCase);
    });

    it('runs analytics on a separate pool with a site_monitor_query tool and a sonnet model', async () => {
        const providers = Reflect.getMetadata(
            MODULE_METADATA.PROVIDERS,
            SiteMonitorReadModule,
        ) as unknown[];
        const analyticsPool = { end: () => Promise.resolve() };
        const moduleRef = await Test.createTestingModule({
            providers: [
                ...(providers as never[]),
                { provide: TransactionRunnerPort, useValue: {} },
                { provide: PG_POOL, useValue: { end: () => Promise.resolve() } },
                {
                    provide: PinoLogger,
                    useValue: {
                        setContext: () => undefined,
                        info: () => undefined,
                        warn: () => undefined,
                    },
                },
                {
                    provide: ACCESS_SCOPE_RESOLVER,
                    useValue: { effective: () => ({ permissions: [] }) },
                },
                {
                    provide: ConfigService,
                    useValue: {
                        get: (key: string): unknown =>
                            key === 'OPENROUTER_API_KEY' ? 'test-key' : undefined,
                    },
                },
            ],
        })
            .overrideProvider(SITE_MONITOR_ANALYTICS_POOL)
            .useValue(analyticsPool)
            .compile();

        expect(SITE_MONITOR_ANALYTICS_POOL).not.toBe(PG_POOL);
        expect(moduleRef.get(SITE_MONITOR_ANALYTICS_POOL)).not.toBe(moduleRef.get(PG_POOL));
        expect(moduleRef.get(SiteMonitorSqlGuardPort)).toBeInstanceOf(SqlQueryGuard);
        expect(moduleRef.get(SiteMonitorAnalyticsQueryPort)).toBeInstanceOf(
            SiteMonitorAnalyticsQuery,
        );
        expect(moduleRef.get(RunAnalyticsQueryUseCase)).toBeInstanceOf(RunAnalyticsQueryUseCase);

        const capability = moduleRef.get<SiteMonitorAgentCapability>(SITE_MONITOR_AGENT_CAPABILITY);
        const deps = (capability as unknown as { deps: SiteMonitorToolsDeps }).deps;
        expect(deps.runAnalyticsQuery).toBe(moduleRef.get(RunAnalyticsQueryUseCase));
        const tools = Object.values(
            createSiteMonitorTools(deps, AgentRunContext.create({ userId: 'u', threadId: 't' })),
        );
        expect(tools.map((t) => t.name)).toContain('site_monitor_query');

        expect(SITE_MONITOR_AGENT_MODEL).toMatchObject({
            name: 'anthropic/claude-sonnet-5.5',
            reasoningEffort: 'medium',
        });
    });
});
