import { expect, it, beforeEach } from 'vitest';
import { describeWithAnalyticsDb } from './analytics-test-db';
import {
    runCatalogQuery,
    runCatalogRow,
    type CatalogRow,
} from './analytics-sql-catalog.test-support';

describeWithAnalyticsDb('AnalyticsSqlCatalog: показатели звонка', (getDb) => {
    beforeEach(async () => {
        await getDb().reset();
    });

    it('считает calls, средний балл % и долю проблемных: 44 из 100 -> 44%', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1', problemCallThreshold: 70 });
        for (let i = 1; i <= 100; i += 1) {
            await db.call({
                callId: i,
                projectId: 'P1',
                totalScore: i <= 44 ? 60 : 80,
                maxScore: 100,
            });
        }
        const row = await runCatalogRow(db.pool, {
            measures: ['calls', 'avg_score_pct', 'min_score_pct', 'max_score_pct', 'problem_share'],
        });
        expect(Number(row.calls)).toBe(100);
        expect(row.avg_score_pct).toBeCloseTo(71.2, 5);
        expect(row.min_score_pct).toBeCloseTo(60, 5);
        expect(row.max_score_pct).toBeCloseTo(80, 5);
        expect(row.problem_share).toBeCloseTo(44, 5);
    });

    it('правило «балл ниже 70%»: звонок ровно 70% не проблемный', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1', problemCallThreshold: 70 });
        await db.call({ callId: 1, projectId: 'P1', totalScore: 70, maxScore: 100 });
        await db.call({ callId: 2, projectId: 'P1', totalScore: 69, maxScore: 100 });
        const row = await runCatalogRow(db.pool, { measures: ['problem_share'] });
        expect(row.problem_share).toBeCloseTo(50, 5);
    });

    it('проект без вычисляемого правила даёт NULL, звонки без балла не в знаменателе', async () => {
        const db = getDb();
        await db.project({ projectId: 'NORULE', problemCallMode: null });
        await db.project({
            projectId: 'ABS',
            problemCallMode: 'SCORE_BELOW',
            problemCallUnit: 'ABSOLUTE',
            problemCallThreshold: 5,
        });
        await db.project({ projectId: 'OK', problemCallThreshold: 70 });
        await db.call({ callId: 1, projectId: 'NORULE', totalScore: 10, maxScore: 100 });
        await db.call({ callId: 2, projectId: 'ABS', totalScore: 10, maxScore: 100 });
        await db.call({ callId: 3, projectId: 'OK', totalScore: 10, maxScore: 100 });
        await db.call({ callId: 4, projectId: 'OK', totalScore: null, maxScore: null });
        const rows = await runCatalogQuery(db.pool, {
            dimension: 'project',
            measures: ['calls', 'problem_share'],
        });
        const byKey: Record<string, CatalogRow | undefined> = Object.fromEntries(
            rows.map((r) => [String(r.key), r]),
        );
        expect(byKey.NORULE?.problem_share).toBeNull();
        expect(byKey.ABS?.problem_share).toBeNull();
        expect(byKey.OK?.problem_share).toBeCloseTo(100, 5);
        expect(Number(byKey.OK?.calls)).toBe(2);
    });

    it('длительность: среднее и сумма', async () => {
        const db = getDb();
        await db.project({ projectId: 'P1' });
        await db.call({ callId: 1, projectId: 'P1', durationSeconds: 100 });
        await db.call({ callId: 2, projectId: 'P1', durationSeconds: 300 });
        const row = await runCatalogRow(db.pool, { measures: ['avg_duration', 'sum_duration'] });
        expect(Number(row.avg_duration)).toBe(200);
        expect(Number(row.sum_duration)).toBe(400);
    });
});
