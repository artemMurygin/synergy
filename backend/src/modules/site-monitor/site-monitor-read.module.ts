import { Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPool, type DatabasePool } from 'slonik';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { SITE_MONITOR_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { configProfile } from '../../shared/config/config-profile';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel, type ChatModelSetting } from '../../shared/llm';
import { AuthModule } from '../auth/auth.module';
import { GetChangeCardUseCase } from './application/get-change-card.use-case';
import { GetPageHistoryUseCase } from './application/get-page-history.use-case';
import { GetReliabilityUseCase } from './application/get-reliability.use-case';
import { GetRunOverviewUseCase } from './application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from './application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from './application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from './application/list-removed-pages.use-case';
import { ListRunsUseCase } from './application/list-runs.use-case';
import { SiteMonitorDigestSettings } from './application/ports/site-monitor-digest-settings.port';
import { SiteMonitorReportQueryPort } from './application/ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './application/ports/site-monitor-settings.port';
import { RunAnalyticsQueryUseCase } from './application/run-analytics-query.use-case';
import { SiteMonitorAnalyticsQueryPort } from './application/ports/site-monitor-analytics-query.port';
import { SiteMonitorSqlGuardPort } from './application/ports/site-monitor-sql-guard.port';
import { SearchChangesInPeriodUseCase } from './application/search-changes-in-period.use-case';
import { Clock } from './domain/ports/clock.port';
import { ShotUrlSignerPort } from './domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from './domain/ports/site-monitor-access.port';
import { AccessScopeSiteMonitorAccess } from './infrastructure/auth/access-scope-site-monitor-access';
import { SqlQueryGuard } from './infrastructure/analytics/sql-query-guard';
import { EnvSiteMonitorDigestSettings } from './infrastructure/env-site-monitor-digest-settings';
import { JwtShotUrlSigner } from './infrastructure/jwt/jwt-shot-url-signer';
import { SiteMonitorAnalyticsQuery } from './infrastructure/persistence/site-monitor-analytics.query';
import { SlonikSiteMonitorReportQuery } from './infrastructure/persistence/slonik-site-monitor-report.query';
import { SystemClock } from './infrastructure/system-clock';
import { SiteMonitorAgentCapability } from './interface/agent/site-monitor-agent.capability';
import { SITE_MONITOR_CONFIG } from './site-monitor.config';
import { SITE_MONITOR_ANALYTICS_POOL } from './site-monitor.tokens';

/** Settings of the site monitor agent. The OpenRouter key stays in env (OPENROUTER_API_KEY). */
export const SITE_MONITOR_AGENT_MODEL: ChatModelSetting = {
    name: 'anthropic/claude-sonnet-5.5',
    provider: 'openrouter',
    reasoningEffort: 'medium',
    promptCache: true,
};

/** Закрывает отдельный пул аналитики при остановке приложения. */
@Injectable()
class AnalyticsPoolLifecycle implements OnApplicationShutdown {
    constructor(@Inject(SITE_MONITOR_ANALYTICS_POOL) private readonly pool: DatabasePool) {}

    async onApplicationShutdown(): Promise<void> {
        await this.pool.end();
    }
}

/**
 * Чтение отчётов монитора сайта и возможность ассистента. Отдельный модуль без TelegramModule:
 * SiteMonitorModule -> TelegramModule -> AssistantModule, прямой импорт SiteMonitorModule в
 * AssistantModule дал бы цикл. Провайдеры объявлены только здесь.
 */
@Module({
    imports: [PostgresModule, AuthModule],
    providers: [
        ListRunsUseCase,
        GetRunOverviewUseCase,
        ListChangeCardsUseCase,
        GetChangeCardUseCase,
        ListAddedPagesUseCase,
        ListRemovedPagesUseCase,
        GetReliabilityUseCase,
        SearchChangesInPeriodUseCase,
        GetPageHistoryUseCase,
        RunAnalyticsQueryUseCase,
        {
            provide: SITE_MONITOR_ANALYTICS_POOL,
            inject: [ConfigService, SiteMonitorSettings],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: SiteMonitorSettings,
            ): Promise<DatabasePool> =>
                createPool(config.get('POSTGRES_URL', { infer: true }), {
                    maximumPoolSize: settings.analytics.queryPoolSize,
                }),
        },
        AnalyticsPoolLifecycle,
        SqlQueryGuard,
        { provide: SiteMonitorSqlGuardPort, useExisting: SqlQueryGuard },
        {
            provide: SiteMonitorAnalyticsQueryPort,
            inject: [SITE_MONITOR_ANALYTICS_POOL],
            useFactory: (pool: DatabasePool): SiteMonitorAnalyticsQueryPort =>
                new SiteMonitorAnalyticsQuery(pool),
        },
        EnvSiteMonitorDigestSettings,
        { provide: SiteMonitorDigestSettings, useExisting: EnvSiteMonitorDigestSettings },
        { provide: SiteMonitorReportQueryPort, useClass: SlonikSiteMonitorReportQuery },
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
        {
            provide: SITE_MONITOR_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                ListRunsUseCase,
                GetRunOverviewUseCase,
                SearchChangesInPeriodUseCase,
                GetChangeCardUseCase,
                ListAddedPagesUseCase,
                ListRemovedPagesUseCase,
                GetPageHistoryUseCase,
                GetReliabilityUseCase,
                RunAnalyticsQueryUseCase,
                SiteMonitorDigestSettings,
                SiteMonitorSettings,
                Clock,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                listRuns: ListRunsUseCase,
                getRunOverview: GetRunOverviewUseCase,
                searchChanges: SearchChangesInPeriodUseCase,
                getChangeCard: GetChangeCardUseCase,
                listAddedPages: ListAddedPagesUseCase,
                listRemovedPages: ListRemovedPagesUseCase,
                getPageHistory: GetPageHistoryUseCase,
                getReliability: GetReliabilityUseCase,
                runAnalyticsQuery: RunAnalyticsQueryUseCase,
                digest: SiteMonitorDigestSettings,
                settings: SiteMonitorSettings,
                clock: Clock,
            ): SiteMonitorAgentCapability =>
                new SiteMonitorAgentCapability(
                    {
                        listRuns,
                        getRunOverview,
                        searchChanges,
                        getChangeCard,
                        listAddedPages,
                        listRemovedPages,
                        getPageHistory,
                        getReliability,
                        runAnalyticsQuery,
                        portalUrl: digest.portalUrl,
                        responseMaxChars: settings.agentResponseMaxChars,
                    },
                    createChatModel(config, SITE_MONITOR_AGENT_MODEL),
                    clock,
                ),
        },
    ],
    exports: [
        ListRunsUseCase,
        GetRunOverviewUseCase,
        ListChangeCardsUseCase,
        GetChangeCardUseCase,
        ListAddedPagesUseCase,
        ListRemovedPagesUseCase,
        GetReliabilityUseCase,
        SearchChangesInPeriodUseCase,
        GetPageHistoryUseCase,
        SiteMonitorDigestSettings,
        SiteMonitorReportQueryPort,
        SiteMonitorAccessPort,
        SiteMonitorSettings,
        ShotUrlSignerPort,
        Clock,
        SITE_MONITOR_AGENT_CAPABILITY,
    ],
})
export class SiteMonitorReadModule {}
