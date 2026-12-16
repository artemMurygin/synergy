import { createVocalAiSettings } from './infrastructure/config/vocal-ai-settings.test-support';
import { beforeAll, expect, it } from 'vitest';
import { AggregationSpec } from './domain/analytics/aggregation-spec.value-object';
import { CallSectionsSpec } from './domain/analytics/call-sections-spec.value-object';
import { OrgSnapshot } from './domain/analytics/org-snapshot';
import { SearchSpec } from './domain/analytics/search-spec.value-object';
import { CallId } from './domain/value-objects/call-id.value-object';
import { AggregateCallsUseCase } from './application/analytics/aggregate-calls.use-case';
import { FakeOrgStructure } from './application/analytics/analytics-test-doubles';
import { GetCallSectionsUseCase } from './application/analytics/get-call-sections.use-case';
import { LookupReferenceUseCase } from './application/analytics/lookup-reference.use-case';
import { SearchCallsUseCase } from './application/analytics/search-calls.use-case';
import { buildCallUrl } from './interface/agent/call-url';
import { describeWithAnalyticsDb } from './infrastructure/persistence/analytics/analytics-test-db';
import { SlonikCallAnalyticsRepository } from './infrastructure/persistence/analytics/slonik-call-analytics.repository';

/**
 * Сквозной сценарий аналитики на временной БД: lookup -> aggregate -> search_calls -> get_call.
 * Оргструктура - test double, данные синтетические. Пропускается без PROGRAMS_ETL_TEST_ADMIN_URL.
 */
describeWithAnalyticsDb('VocalAI analytics: сквозной сценарий', (getDb) => {
    const ORG = new FakeOrgStructure(
        OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null }],
            employees: [
                {
                    userId: 'alpha',
                    fullName: 'alpha',
                    email: 'alpha@example.test',
                    departmentId: 'd1',
                    isActive: true,
                },
            ],
        }),
    );
    const EMPTY_ORG = new FakeOrgStructure(OrgSnapshot.create({ departments: [], employees: [] }));

    const repo = (): SlonikCallAnalyticsRepository =>
        new SlonikCallAnalyticsRepository(getDb().pool, createVocalAiSettings());

    beforeAll(async () => {
        const db = getDb();
        await db.project({ projectId: 'p1', title: 'Проект Альфа' });
        await db.metricGroup({ groupId: 1, projectId: 'p1', name: 'Выявление потребностей' });
        await db.metric({ metricId: 10, projectId: 'p1', title: 'Приветствие', groupId: 1 });
        await db.summaryType({ summaryTypeId: 5, projectId: 'p1', title: 'Итог' });
        await db.tag({
            tagId: 20,
            projectId: 'p1',
            title: 'Теплота',
            values: [
                { tagValueId: 201, value: 'Горячий' },
                { tagValueId: 202, value: 'Холодный' },
            ],
        });
        const calls = [
            { id: 1, name: 'Альфов Алексей', mgr: 'alpha@example.test', score: 80, tag: 201 },
            { id: 2, name: 'Альфов Алексей', mgr: 'alpha@example.test', score: 60, tag: 201 },
            { id: 3, name: 'Бетов Борис', mgr: 'beta@example.test', score: 40, tag: 202 },
            { id: 4, name: 'Гаммов Глеб', mgr: 'gamma1@example.test', score: 90, tag: 202 },
            { id: 5, name: 'Гаммов Глеб', mgr: 'gamma2@example.test', score: 50, tag: 202 },
        ];
        for (const c of calls) {
            await db.call({
                callId: c.id,
                projectId: 'p1',
                manager: c.name,
                managerExternalId: c.mgr,
                totalScore: c.score,
                maxScore: 100,
                scoredAt: new Date('2026-03-10T10:00:00Z'),
            });
            await db.callTag(c.id, c.tag);
            await db.metricScore({
                callId: c.id,
                metricId: 10,
                scoreValue: c.id === 1 ? 10 : 5,
                maxScore: 10,
                citations: c.id === 1 ? [1000 + 5] : [],
            });
            await db.groupScore({ callId: c.id, groupId: 1, scoreSum: 5, scoreSumMax: 10 });
        }
        await db.summary({
            callId: 1,
            summaryTypeId: 5,
            summaryText: 'Клиент обсуждал рассрочку и условия договора',
        });
        for (let i = 0; i < 12; i++) {
            await db.transcriptLine({
                callId: 1,
                lineIndex: i,
                text: i === 8 ? 'Предлагаем рассрочку на год' : `реплика номер ${String(i)}`,
            });
        }
    }, 60_000);

    it('lookup -> aggregate -> search_calls -> get_call', async () => {
        const query = repo();
        const lookup = new LookupReferenceUseCase(query, ORG);

        const employees = await lookup.execute('employee', 'Альфов');
        expect(employees).toHaveLength(1);
        expect(employees[0]).toEqual(expect.objectContaining({ id: 'alpha@example.test' }));
        const tagValues = await lookup.execute('tag', 'Горячий');
        expect(tagValues.map((t) => t.id)).toEqual(['201']);

        const aggregate = new AggregateCallsUseCase(query, ORG);
        const agg = await aggregate.execute(
            {
                employees: [employees[0].id],
                tags: { anyOf: [tagValues[0].id] },
            },
            AggregationSpec.create({
                groupBy: ['employee'],
                measures: ['calls', 'avg_score_pct'],
            }),
            'actor-user',
        );
        expect(agg.kind).toBe('ok');
        if (agg.kind !== 'ok') return;
        expect(agg.rows).toHaveLength(1);
        expect(agg.rows[0].calls).toBe(2);
        expect(agg.rows[0].measures.avg_score_pct).toBeCloseTo(70, 1);
        expect(agg.echo.describe()).toContain('Альфов Алексей');
        expect(agg.echo.describe()).toContain('Горячий');

        const search = new SearchCallsUseCase(query, ORG);
        const found = await search.execute(
            { text: { query: 'рассрочка', in: ['summaries', 'transcript'] } },
            SearchSpec.create({}),
            'actor-user',
        );
        expect(found.kind).toBe('ok');
        if (found.kind !== 'ok') return;
        expect(found.total).toBe(1);
        expect(found.calls[0].id).toBe('1');
        // Расшифровка отдаётся только признаком совпадения; фрагменты - из саммари и обоснований.
        expect(found.calls[0].transcriptMatch).toBe(true);
        const snippets = found.calls[0].snippets ?? [];
        expect(snippets.length).toBeGreaterThan(0);
        expect(snippets.length).toBeLessThanOrEqual(3);
        for (const s of snippets) {
            expect(s.text.length).toBeLessThanOrEqual(160);
            expect(['summary', 'metric_reason']).toContain(s.source);
            expect(s.text).not.toContain('Предлагаем');
        }

        const transcriptOnly = await search.execute(
            { text: { query: 'рассрочка', in: ['transcript'] } },
            SearchSpec.create({}),
            'actor-user',
        );
        expect(transcriptOnly.kind).toBe('ok');
        if (transcriptOnly.kind !== 'ok') return;
        expect(transcriptOnly.calls[0].transcriptMatch).toBe(true);
        expect(transcriptOnly.calls[0].snippets).toBeUndefined();

        const sections = await new GetCallSectionsUseCase(query).execute(
            new CallId(Number(found.calls[0].id)),
            CallSectionsSpec.create({
                sections: ['main', 'metrics'],
            }),
        );
        expect(sections).not.toHaveProperty('transcript');
        expect(sections.projectId).toBe('p1');
        expect(sections.spaceId).toBeNull();
        expect(
            buildCallUrl(
                'https://vocal.example.test/',
                sections.spaceId,
                sections.projectId,
                sections.callId,
            ),
        ).toBeNull();
    });

    it('ambiguous для тёзок: запрос не выполняется', async () => {
        const result = await new AggregateCallsUseCase(repo(), ORG).execute(
            { employees: ['Гаммов Глеб'] },
            AggregationSpec.create({ measures: ['calls'] }),
            'actor-user',
        );
        expect(result.kind).toBe('ambiguous');
        if (result.kind !== 'ambiguous') return;
        expect(result.candidates.map((c) => c.managerId).sort()).toEqual([
            'gamma1@example.test',
            'gamma2@example.test',
        ]);
        expect(result.candidates.every((c) => c.calls === 1)).toBe(true);
    });

    it('отдел при пустой оргструктуре -> org_structure_missing', async () => {
        const result = await new AggregateCallsUseCase(repo(), EMPTY_ORG).execute(
            { departments: ['d1'] },
            AggregationSpec.create({ groupBy: ['department'], measures: ['calls'] }),
            'actor-user',
        );
        expect(result.kind).toBe('org_structure_missing');
    });

    it('отдел с оргструктурой: агрегация по отделу и звонки без отдела', async () => {
        const result = await new AggregateCallsUseCase(repo(), ORG).execute(
            {},
            AggregationSpec.create({ groupBy: ['department'], measures: ['calls'] }),
            'actor-user',
        );
        expect(result.kind).toBe('ok');
        if (result.kind !== 'ok') return;
        const sales = result.rows.find((r) => r.dimensions.department === 'd1');
        expect(sales?.calls).toBe(2);
    });
});
