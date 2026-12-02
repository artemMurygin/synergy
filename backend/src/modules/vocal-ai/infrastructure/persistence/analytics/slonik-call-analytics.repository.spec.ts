import { createVocalAiSettings } from '../../config/vocal-ai-settings.test-support';
import { beforeEach, expect, it } from 'vitest';
import { sql } from 'slonik';
import { AggregationSpec } from '../../../domain/analytics/aggregation-spec.value-object';
import { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { CallSectionsSpec } from '../../../domain/analytics/call-sections-spec.value-object';
import { SearchSpec } from '../../../domain/analytics/search-spec.value-object';
import { AnalyticsQueryTimeoutError } from '../../../domain/errors';
import { CallId } from '../../../domain/value-objects/call-id.value-object';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { SlonikCallAnalyticsRepository } from './slonik-call-analytics.repository';

describeWithAnalyticsDb('SlonikCallAnalyticsRepository', (getDb) => {
    const repo = (timeoutMs = 5000): SlonikCallAnalyticsRepository =>
        new SlonikCallAnalyticsRepository(
            getDb().pool,
            createVocalAiSettings({ analyticsStatementTimeoutMs: timeoutMs }),
        );

    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1', title: 'Проект Альфа' });
        await db.metric({ metricId: 10, projectId: 'p1', title: 'Приветствие' });
        await db.tag({
            tagId: 20,
            projectId: 'p1',
            title: 'Теплота',
            values: [{ tagValueId: 201, value: 'Горячий' }],
        });
        await db.call({
            callId: 1,
            projectId: 'p1',
            manager: 'Иванов Иван',
            managerExternalId: 'ivan@example.test',
            totalScore: 80,
            maxScore: 100,
        });
        await db.metricScore({ callId: 1, metricId: 10, scoreValue: 10, maxScore: 10 });
    });

    it('все методы порта возвращают данные', async () => {
        const r = repo();
        const agg = await r.aggregate(
            CallFilter.empty(),
            AggregationSpec.create({ measures: ['calls'] }),
            null,
        );
        expect(agg.totals.calls).toBe(1);

        const found = await r.search(CallFilter.empty(), SearchSpec.create({}));
        expect(found.total).toBe(1);

        const sections = await r.getSections(
            new CallId(1),
            CallSectionsSpec.create({ sections: ['main'] }),
        );
        expect(sections).not.toBeNull();

        expect(await r.findEmployees('Иванов', 10)).toHaveLength(1);
        expect(await r.findMetricCandidates('Приветствие', undefined, 'all', 10)).toHaveLength(1);
        expect(await r.unsupportedProblemRuleProjects(CallFilter.empty())).toEqual([]);
    });

    it('превышение statement_timeout даёт AnalyticsQueryTimeoutError с подсказкой', async () => {
        const slow = new SlonikCallAnalyticsRepository(
            getDb().pool,
            createVocalAiSettings({ analyticsStatementTimeoutMs: 50 }),
        );
        const run = slow.runReadOnly((c) => c.query(sql.unsafe`SELECT pg_sleep(2)`));
        await expect(run).rejects.toBeInstanceOf(AnalyticsQueryTimeoutError);
        await expect(run).rejects.toThrow('запрос слишком тяжёлый, сузьте период или фильтр');
    });

    it('запись внутри транзакции отклоняется БД', async () => {
        await expect(
            repo().runReadOnly((c) =>
                c.query(sql.unsafe`DELETE FROM vocal_ai_calls WHERE call_id = 1`),
            ),
        ).rejects.toThrow(/read-only/i);
        const rows = await getDb().rows('SELECT call_id FROM vocal_ai_calls');
        expect(rows).toHaveLength(1);
    });
});
