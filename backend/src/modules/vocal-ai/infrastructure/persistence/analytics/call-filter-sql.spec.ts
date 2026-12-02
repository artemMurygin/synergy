import { sql } from 'slonik';
import { z } from 'zod';
import { beforeEach, expect, it } from 'vitest';
import {
    CallFilter,
    type CallFilterProps,
} from '../../../domain/analytics/call-filter.value-object';
import {
    EmployeeKey,
    NO_MATCH_EMPLOYEE_KEY,
} from '../../../domain/analytics/employee-key.value-object';
import { describeWithAnalyticsDb, type AnalyticsTestDb } from './analytics-test-db';
import { CallFilterSqlBuilder } from './call-filter-sql';

const CALL_ID = z.object({ call_id: z.union([z.number(), z.bigint()]) });

describeWithAnalyticsDb('CallFilterSqlBuilder: условия по звонку', (getDb) => {
    const find = async (db: AnalyticsTestDb, props: CallFilterProps): Promise<number[]> => {
        const { fragment } = CallFilterSqlBuilder.build(CallFilter.create(props));
        const rows = await db.pool.any(
            sql.type(
                CALL_ID,
            )`SELECT c.call_id FROM vocal_ai_calls c ${fragment} ORDER BY c.call_id`,
        );
        return rows.map((r) => Number(r.call_id));
    };

    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1' });
        await db.project({ projectId: 'p2' });
        await db.project({
            projectId: 'p3',
            problemCallMode: 'SCORE_ABOVE',
            problemCallThreshold: 50,
        });
        await db.project({
            projectId: 'p4',
            problemCallMode: 'SCORE_BELOW',
            problemCallThreshold: 5,
            problemCallUnit: 'ABSOLUTE',
        });
        await db.call({
            callId: 1,
            projectId: 'p1',
            managerExternalId: 'Ivan@Example.test',
            manager: 'Иванов Иван',
            callType: 'incoming',
            callCreatedAt: new Date('2026-03-10T09:00:00Z'),
            callCompletedAt: new Date('2026-03-10T09:05:00Z'),
            scoredAt: new Date('2026-03-12T09:00:00Z'),
            durationSeconds: 100,
            totalScore: 40,
            maxScore: 100,
            field1: 'a',
            fieldAi: 'x',
        });
        await db.call({
            callId: 2,
            projectId: 'p1',
            managerExternalId: null,
            manager: 'Пётр Петров',
            callType: 'outgoing',
            callCreatedAt: new Date('2026-03-20T09:00:00Z'),
            callCompletedAt: new Date('2026-04-02T09:00:00Z'),
            scoredAt: null,
            durationSeconds: 600,
            totalScore: 80,
            maxScore: 100,
            field1: 'b',
            detailSynced: false,
        });
        await db.call({
            callId: 3,
            projectId: 'p2',
            managerExternalId: 'ivan@example.test',
            manager: 'Иванов Иван',
            callType: 'incoming',
            callCreatedAt: new Date('2026-04-05T09:00:00Z'),
            durationSeconds: 30,
            totalScore: 0,
            maxScore: 0,
        });
        await db.call({ callId: 4, projectId: 'p3', totalScore: 10, maxScore: 100 });
        await db.call({ callId: 5, projectId: 'p4', totalScore: 1, maxScore: 10 });
    });

    it('пустой фильтр - без условий, все звонки', async () => {
        const { fragment, conditions } = CallFilterSqlBuilder.build(CallFilter.empty());
        expect(conditions).toHaveLength(0);
        expect(fragment.sql).toBe('');
        expect(await find(getDb(), {})).toEqual([1, 2, 3, 4, 5]);
    });

    it('проекты', async () => {
        expect(await find(getDb(), { projectIds: ['p2', 'p1'] })).toEqual([1, 2, 3]);
    });

    it('employeeKeys: email без регистра и name: для звонков без managerId', async () => {
        const keys = [new EmployeeKey('ivan@example.test'), new EmployeeKey('name:петр петров')];
        expect(await find(getDb(), { employeeKeys: keys })).toEqual([1, 2, 3]);
        expect(await find(getDb(), { employeeKeys: [keys[1]] })).toEqual([2]);
    });

    it('ключ пустого пересечения принимается PostgreSQL и не находит звонков', async () => {
        expect(
            await find(getDb(), { employeeKeys: [new EmployeeKey(NO_MATCH_EMPLOYEE_KEY)] }),
        ).toEqual([]);
    });

    it('excludedEmployeeKeys: исключает ключи, звонки без managerId и без ФИО остаются', async () => {
        await getDb().call({ callId: 6, projectId: 'p1', manager: null, managerExternalId: null });
        const ivan = new EmployeeKey('ivan@example.test');
        const petr = new EmployeeKey('name:петр петров');
        expect(await find(getDb(), { excludedEmployeeKeys: [ivan] })).toEqual([2, 4, 5, 6]);
        expect(await find(getDb(), { excludedEmployeeKeys: [ivan, petr] })).toEqual([4, 5, 6]);
        expect(await find(getDb(), { excludedEmployeeKeys: [] })).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('employeeKeys вместе с excludedEmployeeKeys: включение И исключение', async () => {
        const ivan = new EmployeeKey('ivan@example.test');
        const petr = new EmployeeKey('name:петр петров');
        expect(
            await find(getDb(), { employeeKeys: [ivan, petr], excludedEmployeeKeys: [petr] }),
        ).toEqual([1, 3]);
    });

    it('период по created / completed / scored: [from, to)', async () => {
        const from = new Date('2026-03-15T00:00:00Z');
        const to = new Date('2026-04-05T09:00:00Z');
        expect(await find(getDb(), { period: { from, to } })).toEqual([2]);
        expect(await find(getDb(), { period: { from, by: 'completed' } })).toEqual([2, 3]);
        expect(await find(getDb(), { period: { from, by: 'scored' } })).toEqual([]);
        expect(
            await find(getDb(), { period: { to: new Date('2026-03-13T00:00:00Z'), by: 'scored' } }),
        ).toEqual([1]);
    });

    it('типы звонков, длительность, балл и балл %', async () => {
        expect(await find(getDb(), { callTypes: ['outgoing'] })).toEqual([2]);
        expect(await find(getDb(), { durationSeconds: { min: 50, max: 100 } })).toEqual([1]);
        expect(await find(getDb(), { score: { min: 40, max: 80 } })).toEqual([1, 2]);
        expect(await find(getDb(), { scorePercent: { min: 50 } })).toEqual([2]);
        expect(await find(getDb(), { scorePercent: { max: 10 } })).toEqual([4, 5]);
    });

    it('problem по правилу проекта; невычисляемые правила не совпадают', async () => {
        // p1 порог 50%: звонок 1 (40%) проблемный, 2 (80%) нет; звонок 3 без максимума; p3/p4 невычисляемы
        expect(await find(getDb(), { problem: true })).toEqual([1]);
        expect(await find(getDb(), { problem: false })).toEqual([2]);
    });

    it('fields и hasTranscript', async () => {
        expect(await find(getDb(), { fields: { field1: ['a', 'b'] } })).toEqual([1, 2]);
        expect(await find(getDb(), { fields: { fieldAi: ['x'] } })).toEqual([1]);
        expect(await find(getDb(), { hasTranscript: false })).toEqual([2]);
        expect(await find(getDb(), { hasTranscript: true })).toEqual([1, 3, 4, 5]);
    });

    it('комбинация условий через И', async () => {
        expect(
            await find(getDb(), {
                projectIds: ['p1'],
                callTypes: ['incoming'],
                scorePercent: { max: 50 },
                problem: true,
                fields: { field1: ['a'] },
            }),
        ).toEqual([1]);
        expect(await find(getDb(), { projectIds: ['p2'], callTypes: ['outgoing'] })).toEqual([]);
    });
});
