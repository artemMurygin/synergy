import { vi } from 'vitest';
import type { AnalyticsSql } from '../../application/analytics/analytics-sql';
import type { AnalyticsQueryLimits } from '../../application/analytics/analytics-query-limits';
import type { AnalyticsQueryResult } from '../../application/analytics/analytics-query-result';
import { SiteMonitorAnalyticsQueryPort } from '../../application/ports/site-monitor-analytics-query.port';
import { SiteMonitorSqlGuardPort } from '../../application/ports/site-monitor-sql-guard.port';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';

export class FakeAccess extends SiteMonitorAccessPort {
    constructor(private readonly allowed: boolean) {
        super();
    }

    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

export class FakeSqlGuard extends SiteMonitorSqlGuardPort {
    readonly checked: AnalyticsSql[] = [];

    failWith: Error | null = null;

    async check(sql: AnalyticsSql): Promise<void> {
        this.checked.push(sql);
        if (this.failWith !== null) return Promise.reject(this.failWith);
        return Promise.resolve();
    }
}

export class FakeAnalyticsQuery extends SiteMonitorAnalyticsQueryPort {
    readonly calls: { sql: AnalyticsSql; limits: AnalyticsQueryLimits }[] = [];

    failWith: Error | null = null;

    result: AnalyticsQueryResult = {
        columns: ['n'],
        rows: [[1], [2]],
        rowCount: 2,
        truncated: false,
    };

    async run(sql: AnalyticsSql, limits: AnalyticsQueryLimits): Promise<AnalyticsQueryResult> {
        this.calls.push({ sql, limits });
        if (this.failWith !== null) return Promise.reject(this.failWith);
        return Promise.resolve(this.result);
    }
}

export function recordingLogger(): {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    setContext: () => void;
} {
    return { info: vi.fn(), warn: vi.fn(), setContext: () => undefined };
}
