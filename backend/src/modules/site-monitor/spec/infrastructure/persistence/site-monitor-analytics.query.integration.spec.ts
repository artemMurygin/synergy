import { sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnalyticsQueryLimits } from '../../../application/analytics/analytics-query-limits';
import { AnalyticsSql } from '../../../application/analytics/analytics-sql';
import type { AnalyticsQueryResult } from '../../../application/analytics/analytics-query-result';
import { AnalyticsQueryError } from '../../../domain/errors';
import { SiteMonitorAnalyticsQuery } from '../../../infrastructure/persistence/site-monitor-analytics.query';
import {
    createOutboxTestDatabase,
    type OutboxTestDatabase,
} from '../../../../../shared/outbox/testing/outbox-fixtures';

const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

const limits = (
    overrides: Partial<Parameters<typeof AnalyticsQueryLimits.of>[0]> = {},
): AnalyticsQueryLimits =>
    AnalyticsQueryLimits.of({
        maxRows: 200,
        timeoutMs: 1000,
        workMemMb: 32,
        cellMaxChars: 300,
        ...overrides,
    });

describe.skipIf(adminUrl === undefined)('SiteMonitorAnalyticsQuery', () => {
    let database: OutboxTestDatabase;
    let pool: DatabasePool;
    let query: SiteMonitorAnalyticsQuery;

    beforeAll(async () => {
        database = await createOutboxTestDatabase(adminUrl ?? '', 'sm_analytics');
        pool = await database.createPool();
        query = new SiteMonitorAnalyticsQuery(pool);
    });

    afterAll(async () => {
        await pool.end();
        await database.drop();
    });

    const run = (text: string, l = limits()): Promise<AnalyticsQueryResult> =>
        query.run(AnalyticsSql.of(text), l);

    it('returns top paths by count(DISTINCT date) in ORDER BY order', async () => {
        const result = await run(`
            WITH t(date, path) AS (VALUES
                ('2026-05-01'::date, '/a'), ('2026-05-02', '/a'), ('2026-05-02', '/a'),
                ('2026-05-01', '/b'), ('2026-05-01', '/c'), ('2026-05-03', '/c'), ('2026-05-04', '/c'))
            SELECT path, count(DISTINCT date) AS days FROM t
            GROUP BY path ORDER BY days DESC, path`);
        expect(result.columns).toEqual(['path', 'days']);
        expect(result.rows).toEqual([
            ['/c', 3],
            ['/a', 2],
            ['/b', 1],
        ]);
        expect(result.rowCount).toBe(3);
        expect(result.truncated).toBe(false);
    });

    it('cuts rows to maxRows and marks truncated', async () => {
        const result = await run(
            'SELECT g AS n FROM generate_series(1, 5000) g ORDER BY g',
            limits(),
        );
        expect(result.rows).toHaveLength(200);
        expect(result.rowCount).toBe(200);
        expect(result.truncated).toBe(true);
        expect(result.rows[0]).toEqual([1]);
        expect(result.rows[199]).toEqual([200]);
    });

    it('is not truncated when rows equal maxRows', async () => {
        const result = await run('SELECT g FROM generate_series(1, 5) g', limits({ maxRows: 5 }));
        expect(result.rowCount).toBe(5);
        expect(result.truncated).toBe(false);
    });

    it('converts cell types', async () => {
        const result = await run(
            `SELECT date '2026-05-01' AS d, timestamptz '2026-05-01 10:30:00+00' AS ts,
                    5::bigint AS b, 1.5::numeric AS n, '{"a":1}'::jsonb AS j, ARRAY[1,2] AS a`,
        );
        expect(result.rows[0]).toEqual([
            '2026-05-01',
            '2026-05-01T10:30:00.000Z',
            5,
            1.5,
            '{"a":1}',
            '[1,2]',
        ]);
    });

    it('interrupts a long query by timeout (adapter without guard)', async () => {
        const error = await run('SELECT pg_sleep(5)', limits({ timeoutMs: 200 })).catch(
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(AnalyticsQueryError);
        expect(error).toMatchObject({ reason: 'timeout' });
    });

    it('rejects writes in READ ONLY mode', async () => {
        const error = await run(
            "WITH x AS (INSERT INTO schema_migrations(name) VALUES ('zz') RETURNING 1) SELECT * FROM x",
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(Error);
        const rows = await pool.any(sql.unsafe`SELECT 1 FROM schema_migrations WHERE name = 'zz'`);
        expect(rows).toHaveLength(0);
    });

    it('reports unknown column as invalid with the column name', async () => {
        const error = await run('SELECT missing_col FROM sm_days').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AnalyticsQueryError);
        expect(error).toMatchObject({ reason: 'invalid' });
        expect((error as AnalyticsQueryError).message).toContain('missing_col');
    });

    it('leaves the connection reusable after errors', async () => {
        const result = await run('SELECT 1 AS one');
        expect(result.rows).toEqual([[1]]);
    });
});
