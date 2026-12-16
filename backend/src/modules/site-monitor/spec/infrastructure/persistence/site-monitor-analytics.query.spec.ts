import type { DatabasePool } from 'slonik';
import { describe, expect, it } from 'vitest';
import { AnalyticsQueryLimits } from '../../../application/analytics/analytics-query-limits';
import { AnalyticsSql } from '../../../application/analytics/analytics-sql';
import { AnalyticsQueryError } from '../../../domain/errors';
import { SiteMonitorAnalyticsQuery } from '../../../infrastructure/persistence/site-monitor-analytics.query';

const limits = AnalyticsQueryLimits.of({
    maxRows: 10,
    timeoutMs: 1000,
    workMemMb: 4,
    cellMaxChars: 300,
});

function poolReturning(names: string[], rows: Record<string, unknown>[]): DatabasePool {
    const connection = {
        query: (): Promise<unknown> =>
            Promise.resolve({
                rows,
                fields: names.map((name) => ({ name, dataTypeId: 23 })),
            }),
    };
    return {
        connect: (handler: (c: unknown) => Promise<unknown>) => handler(connection),
    } as unknown as DatabasePool;
}

describe('SiteMonitorAnalyticsQuery duplicate column names', () => {
    it('rejects results with repeated column names instead of returning wrong values', async () => {
        const query = new SiteMonitorAnalyticsQuery(
            poolReturning(['section', 'count', 'count'], [{ section: '/media', count: 9 }]),
        );
        const sql = AnalyticsSql.of('SELECT section, count(*), count(DISTINCT date) FROM sm_cards');
        const error = await query.run(sql, limits).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AnalyticsQueryError);
        expect((error as Error).message).toContain('count');
    });

    it('returns unique columns as before', async () => {
        const query = new SiteMonitorAnalyticsQuery(poolReturning(['a', 'b'], [{ a: 1, b: 2 }]));
        const sql = AnalyticsSql.of('SELECT 1 AS a, 2 AS b FROM sm_days');
        const result = await query.run(sql, limits);
        expect(result.rows).toEqual([[1, 2]]);
    });
});
