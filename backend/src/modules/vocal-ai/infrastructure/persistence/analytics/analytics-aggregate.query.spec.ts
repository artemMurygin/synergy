import { beforeEach, expect, it } from 'vitest';
import type { AggregateRow } from '../../../domain/analytics/analytics-results';
import { AggregationSpec } from '../../../domain/analytics/aggregation-spec.value-object';
import { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { EmployeeKey } from '../../../domain/analytics/employee-key.value-object';
import { OrgSnapshot } from '../../../domain/analytics/org-snapshot';
import { aggregateCalls } from './analytics-aggregate.query';
import { describeWithAnalyticsDb } from './analytics-test-db';

const ORG = OrgSnapshot.create({
    departments: [
        { id: 'dep-a', name: 'Отдел А', headUserId: null, parentId: null },
        { id: 'dep-b', name: 'Отдел Б', headUserId: null, parentId: null },
    ],
    employees: [
        {
            userId: 'anna',
            fullName: 'anna',
            email: 'anna@example.test',
            departmentId: 'dep-a',
            isActive: true,
        },
        {
            userId: 'boris',
            fullName: 'boris',
            email: 'boris@example.test',
            departmentId: 'dep-a',
            isActive: true,
        },
        {
            userId: 'clara',
            fullName: 'clara',
            email: 'clara@example.test',
            departmentId: 'dep-b',
            isActive: true,
        },
    ],
});

describeWithAnalyticsDb('aggregateCalls', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1', title: 'Проект один' });
        await db.metric({ metricId: 10, projectId: 'p1', title: 'Приветствие' });
        await db.tag({
            tagId: 1,
            projectId: 'p1',
            values: [
                { tagValueId: 11, value: 'Горячий' },
                { tagValueId: 12, value: 'Холодный' },
            ],
        });
        const calls: [number, string, string, number, number, number?][] = [
            // callId, email, ФИО, totalScore, duration, tagValue
            [1, 'anna@example.test', 'Анна Тестова', 80, 100, 11],
            [2, 'anna@example.test', 'Анна Тестова', 40, 200, 11],
            [3, 'boris@example.test', 'Борис Тестов', 60, 300, 12],
            [4, 'clara@example.test', 'Клара Тестова', 100, 400],
            [5, 'stranger@example.test', 'Чужой Сотрудник', 20, 500],
        ];
        for (const [callId, email, manager, totalScore, durationSeconds, tagValue] of calls) {
            await db.call({
                callId,
                projectId: 'p1',
                managerExternalId: email,
                manager,
                totalScore,
                maxScore: 100,
                durationSeconds,
            });
            if (tagValue !== undefined) await db.callTag(callId, tagValue);
        }
        // Метрика: Анна 10 и 0, Борис 5, Клара - исключение, Чужой 10
        await db.metricScore({ callId: 1, metricId: 10, scoreValue: 10, maxScore: 10 });
        await db.metricScore({ callId: 2, metricId: 10, scoreValue: 0, maxScore: 10 });
        await db.metricScore({ callId: 3, metricId: 10, scoreValue: 6, maxScore: 10 });
        await db.metricScore({
            callId: 4,
            metricId: 10,
            scoreValue: 0,
            maxScore: 10,
            isException: true,
        });
        await db.metricScore({ callId: 5, metricId: 10, scoreValue: 10, maxScore: 10 });
    });

    const run = (
        spec: Parameters<typeof AggregationSpec.create>[0],
        filter: Parameters<typeof CallFilter.create>[0] = {},
        org: OrgSnapshot | null = null,
    ): ReturnType<typeof aggregateCalls> =>
        aggregateCalls(getDb().pool, CallFilter.create(filter), AggregationSpec.create(spec), org);

    it('средний балл по значениям тега, включая «Нет значения»', async () => {
        const result = await run({
            groupBy: ['tag'],
            tagId: '1',
            measures: ['calls', 'avg_score_pct', 'tag_share'],
            sort: { by: 'calls', dir: 'desc' },
        });
        const byLabel = Object.fromEntries(result.rows.map((r) => [r.labels.tag, r])) as Record<
            string,
            AggregateRow
        >;
        expect(byLabel['Горячий'].calls).toBe(2);
        expect(byLabel['Горячий'].measures.avg_score_pct).toBeCloseTo(60);
        expect(byLabel['Горячий'].measures.tag_share).toBeCloseTo(40);
        expect(byLabel['Холодный'].measures.avg_score_pct).toBeCloseTo(60);
        expect(byLabel['Нет значения'].calls).toBe(2);
        expect(byLabel['Нет значения'].measures.avg_score_pct).toBeCloseTo(60);
        expect(byLabel['Нет значения'].dimensions.tag).toBeNull();
        expect(result.totalRows).toBe(3);
        expect(result.totals.calls).toBe(5);
    });

    it('выполнение метрики по сотрудникам отдела (снимок оргструктуры)', async () => {
        const result = await run(
            {
                groupBy: ['employee'],
                measures: ['calls', 'metric_avg_pct'],
                metricId: '10',
                sort: { by: 'metric_avg_pct', dir: 'desc' },
            },
            { employeeKeys: ORG.employeeEmailsOf(['dep-a']).map((e) => new EmployeeKey(e)) },
            ORG,
        );
        expect(result.rows.map((r) => r.dimensions.employee)).toEqual([
            'boris@example.test',
            'anna@example.test',
        ]);
        expect(result.rows[0].labels.employee).toBe('Борис Тестов');
        expect(result.rows[0].measures.metric_avg_pct).toBeCloseTo(60);
        expect(result.rows[1].measures.metric_avg_pct).toBeCloseTo(50);
        expect(result.totals.calls).toBe(3);
    });

    it('рейтинг по сотрудникам по набору метрик разных проектов', async () => {
        const db = getDb();
        await db.project({ projectId: 'p2', title: 'Проект два' });
        await db.metric({ metricId: 30, projectId: 'p2', title: 'Возражения' });
        for (const [callId, email] of [
            [6, 'anna@example.test'],
            [7, 'boris@example.test'],
        ] as const) {
            await db.call({
                callId,
                projectId: 'p2',
                managerExternalId: email,
                manager: email,
                totalScore: 50,
                maxScore: 100,
                durationSeconds: 60,
            });
        }
        await db.metricScore({ callId: 6, metricId: 30, scoreValue: 10, maxScore: 10 });
        await db.metricScore({ callId: 7, metricId: 30, scoreValue: 0, maxScore: 10 });
        const result = await run({
            groupBy: ['employee'],
            measures: ['calls', 'metric_avg_pct', 'metric_fail_share'],
            metricIds: ['10', '30'],
            minCalls: 2,
            sort: { by: 'metric_avg_pct', dir: 'asc' },
        });
        expect(result.rows.map((r) => r.dimensions.employee)).toEqual([
            'boris@example.test',
            'anna@example.test',
        ]);
        expect(result.rows[0].measures.metric_avg_pct).toBeCloseTo(30);
        expect(result.rows[1].measures.metric_avg_pct).toBeCloseTo(((10 / 10 + 0 + 1) / 3) * 100);
        expect(result.rows[0].measures.metric_fail_share).toBeDefined();
        expect(result.totals.calls).toBeGreaterThan(0);
    });

    it('metricIds из одного id совпадает с прежним metricId', async () => {
        const base = {
            groupBy: ['employee' as const],
            measures: ['calls' as const, 'metric_avg_pct' as const],
        };
        const one = await run({ ...base, metricId: '10' });
        const set = await run({ ...base, metricIds: ['10'] });
        expect(set).toEqual(one);
    });

    it('несколько metricIds: показатели звонка вместе с показателями метрики отклоняются (иначе задвоение)', async () => {
        await expect(
            run({
                groupBy: ['employee'],
                measures: ['calls', 'sum_duration', 'metric_avg_pct'],
                metricIds: ['10', '30'],
            }),
        ).rejects.toThrow(/нескольких метриках/i);
    });

    it('несколько metricIds: groupBy metric допускает показатели звонка', async () => {
        const result = await run({
            groupBy: ['metric'],
            measures: ['calls', 'sum_duration', 'metric_avg_pct'],
            metricIds: ['10', '30'],
        });
        expect(result.rows.length).toBeGreaterThan(0);
    });

    it('группировка по отделу: названия и счётчик звонков без сопоставления', async () => {
        const result = await run(
            { groupBy: ['department'], measures: ['calls', 'avg_score_pct'] },
            {},
            ORG,
        );
        const byKey = Object.fromEntries(
            result.rows.map((r) => [r.dimensions.department, r]),
        ) as Record<string, AggregateRow | undefined>;
        expect(byKey['dep-a']?.calls).toBe(3);
        expect(byKey['dep-a']?.labels.department).toBe('Отдел А');
        expect(byKey['dep-b']?.calls).toBe(1);
        expect(byKey['dep-a']?.unmatchedCalls).toBeUndefined();
        expect(result.rows.find((r) => r.dimensions.department === null)).toMatchObject({
            calls: 1,
            unmatchedCalls: 1,
            labels: { department: 'Без отдела' },
        });
    });

    it('условие having на показатель и minCalls', async () => {
        const having = await run({
            groupBy: ['employee'],
            measures: ['calls', 'avg_score_pct'],
            having: [{ measure: 'avg_score_pct', min: 70 }],
        });
        expect(having.rows.map((r) => r.dimensions.employee).sort()).toEqual([
            'clara@example.test',
        ]);
        expect(having.totalRows).toBe(1);

        const minCalls = await run({
            groupBy: ['employee'],
            measures: ['calls'],
            minCalls: 2,
        });
        expect(minCalls.rows.map((r) => r.dimensions.employee)).toEqual(['anna@example.test']);
    });

    it('limit урезует строки, totals и totalRows - по всем', async () => {
        const result = await run({
            groupBy: ['employee'],
            measures: ['calls', 'sum_duration'],
            sort: { by: 'sum_duration', dir: 'desc' },
            limit: 2,
        });
        expect(result.rows).toHaveLength(2);
        expect(result.rows[0].dimensions.employee).toBe('stranger@example.test');
        expect(result.totalRows).toBe(4);
        expect(result.totals.calls).toBe(5);
        expect(result.totals.measures.sum_duration).toBe(1500);
    });

    it('две группировки и без группировки', async () => {
        const two = await run({ groupBy: ['project', 'employee'], measures: ['calls'] });
        expect(two.totalRows).toBe(4);
        expect(two.rows[0].dimensions.project).toBe('p1');
        const none = await run({ measures: ['calls', 'avg_score_pct'] });
        expect(none.rows).toHaveLength(1);
        expect(none.rows[0].measures.avg_score_pct).toBeCloseTo(60);
    });

    it('группа метрик: звонок учитывается в группе один раз', async () => {
        const db = getDb();
        await db.metricGroup({ groupId: 100, projectId: 'p1', name: 'Группа А' });
        await db.exec('UPDATE vocal_ai_metrics SET group_id = 100 WHERE metric_id = 10');
        await db.metric({ metricId: 20, projectId: 'p1', groupId: 100 });
        await db.metricScore({ callId: 1, metricId: 20, scoreValue: 1, maxScore: 10 });
        const result = await run({
            groupBy: ['metric_group'],
            measures: ['calls', 'avg_score_pct'],
        });
        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].labels.metric_group).toBe('Группа А');
        expect(result.rows[0].calls).toBe(5);
        expect(result.rows[0].measures.avg_score_pct).toBeCloseTo(60);
    });

    it('группа метрик: итог не размножается по числу групп звонка', async () => {
        const db = getDb();
        await db.metricGroup({ groupId: 100, projectId: 'p1', name: 'Группа А' });
        await db.metricGroup({ groupId: 101, projectId: 'p1', name: 'Группа Б' });
        await db.exec('UPDATE vocal_ai_metrics SET group_id = 100 WHERE metric_id = 10');
        await db.metric({ metricId: 20, projectId: 'p1', groupId: 101 });
        await db.metricScore({ callId: 1, metricId: 20, scoreValue: 1, maxScore: 10 });
        const result = await run({
            groupBy: ['metric_group'],
            measures: ['calls', 'sum_duration'],
        });
        expect(result.totals.calls).toBe(5);
        expect(result.totals.measures.sum_duration).toBe(1500);
    });

    it('department без снимка оргструктуры - ошибка', async () => {
        await expect(run({ groupBy: ['department'] })).rejects.toThrow(/оргструктур/i);
    });
});
