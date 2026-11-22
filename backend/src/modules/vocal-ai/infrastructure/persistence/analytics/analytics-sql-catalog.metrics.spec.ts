import { beforeEach, expect, it } from 'vitest';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { runCatalogRow } from './analytics-sql-catalog.test-support';

describeWithAnalyticsDb('AnalyticsSqlCatalog: показатели метрики', (getDb) => {
    beforeEach(async () => {
        await getDb().reset();
    });

    it('средний % выполнения, доля «не выполнена», исключения вне средних', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1' });
        await db.metric({ metricId: 1, projectId: 'P1', minScore: 0, maxScore: 10 });
        for (let i = 1; i <= 5; i += 1) {
            await db.call({ callId: i, projectId: 'P1' });
        }
        await db.metricScore({ callId: 1, metricId: 1, scoreValue: 10, maxScore: 10 });
        await db.metricScore({ callId: 2, metricId: 1, scoreValue: 5, maxScore: 10 });
        await db.metricScore({ callId: 3, metricId: 1, scoreValue: 0, maxScore: 10 });
        await db.metricScore({ callId: 4, metricId: 1, scoreValue: 10, maxScore: 10 });
        await db.metricScore({
            callId: 5,
            metricId: 1,
            scoreValue: 0,
            maxScore: 10,
            isException: true,
        });
        const row = await runCatalogRow(db.pool, {
            dimension: 'metric',
            measures: [
                'metric_avg_score',
                'metric_avg_pct',
                'metric_fail_share',
                'exceptions',
                'exceptions_share',
                'calls',
            ],
        });
        expect(row.key).toBe('1');
        expect(row.metric_avg_score).toBeCloseTo(6.25, 5);
        expect(row.metric_avg_pct).toBeCloseTo(62.5, 5);
        expect(row.metric_fail_share).toBeCloseTo(50, 5);
        expect(Number(row.exceptions)).toBe(1);
        expect(row.exceptions_share).toBeCloseTo(20, 5);
        expect(Number(row.calls)).toBe(5);
    });

    it('штрафная метрика (min -5, max 0): -5 -> 0%, 0 -> 100%', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1' });
        await db.metric({ metricId: 2, projectId: 'P1', minScore: -5, maxScore: 0 });
        await db.call({ callId: 1, projectId: 'P1' });
        await db.call({ callId: 2, projectId: 'P1' });
        await db.metricScore({ callId: 1, metricId: 2, scoreValue: -5, maxScore: 0 });
        await db.metricScore({ callId: 2, metricId: 2, scoreValue: 0, maxScore: 0 });
        const row = await runCatalogRow(db.pool, {
            dimension: 'metric',
            measures: ['metric_avg_pct', 'metric_fail_share'],
        });
        expect(row.metric_avg_pct).toBeCloseTo(50, 5);
        expect(row.metric_fail_share).toBeCloseTo(50, 5);
    });

    it('метрика с max = min: процент NULL, без деления на ноль', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1' });
        await db.metric({ metricId: 3, projectId: 'P1', minScore: 1, maxScore: 1 });
        await db.call({ callId: 1, projectId: 'P1' });
        await db.metricScore({ callId: 1, metricId: 3, scoreValue: 1, maxScore: 1 });
        const row = await runCatalogRow(db.pool, {
            dimension: 'metric',
            measures: ['metric_avg_pct'],
        });
        expect(row.metric_avg_pct).toBeNull();
    });

    it('все оценки - исключения: средние NULL, исключения посчитаны', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1' });
        await db.metric({ metricId: 1, projectId: 'P1' });
        await db.call({ callId: 1, projectId: 'P1' });
        await db.metricScore({
            callId: 1,
            metricId: 1,
            scoreValue: 0,
            maxScore: 10,
            isException: true,
        });
        const row = await runCatalogRow(db.pool, {
            dimension: 'metric',
            measures: ['metric_avg_pct', 'metric_fail_share', 'exceptions'],
        });
        expect(row.metric_avg_pct).toBeNull();
        expect(row.metric_fail_share).toBeNull();
        expect(Number(row.exceptions)).toBe(1);
    });
});
