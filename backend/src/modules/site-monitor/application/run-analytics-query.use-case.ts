import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AnalyticsQueryError } from '../domain/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { AnalyticsQueryLimits } from './analytics/analytics-query-limits';
import type { AnalyticsQueryResult } from './analytics/analytics-query-result';
import { AnalyticsSql } from './analytics/analytics-sql';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorAnalyticsQueryPort } from './ports/site-monitor-analytics-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
import { SiteMonitorSqlGuardPort } from './ports/site-monitor-sql-guard.port';

@Injectable()
export class RunAnalyticsQueryUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly guard: SiteMonitorSqlGuardPort,
        private readonly query: SiteMonitorAnalyticsQueryPort,
        private readonly settings: SiteMonitorSettings,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(RunAnalyticsQueryUseCase.name);
    }

    /** Текст SQL в лог не попадает: только длина. */
    async execute(command: { userId: string; sql: string }): Promise<AnalyticsQueryResult> {
        await loadReadableActor(this.access, command.userId);
        const sql = AnalyticsSql.of(command.sql);
        const { analytics } = this.settings;
        const limits = AnalyticsQueryLimits.of({
            maxRows: analytics.queryMaxRows,
            timeoutMs: analytics.queryTimeoutMs,
            workMemMb: analytics.queryWorkMemMb,
            cellMaxChars: analytics.queryCellMaxChars,
        });
        const startedAt = Date.now();
        try {
            await this.guard.check(sql);
            const result = await this.query.run(sql, limits);
            this.logger.info(
                {
                    userId: command.userId,
                    sqlLengthChars: sql.text.length,
                    durationMs: Date.now() - startedAt,
                    rowCount: result.rowCount,
                    truncated: result.truncated,
                },
                'Analytics query finished',
            );
            return result;
        } catch (error) {
            if (error instanceof AnalyticsQueryError) {
                this.logger.warn({ reason: error.reason }, 'Analytics query rejected');
            }
            throw error;
        }
    }
}
