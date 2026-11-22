import { sql } from 'slonik';
import { z } from 'zod';
import { beforeEach, expect, it } from 'vitest';
import {
    CallFilter,
    type CallFilterProps,
} from '../../../domain/analytics/call-filter.value-object';
import { describeWithAnalyticsDb, type AnalyticsTestDb } from './analytics-test-db';
import { CallFilterSqlBuilder } from './call-filter-sql';

const CALL_ID = z.object({ call_id: z.union([z.number(), z.bigint()]) });

describeWithAnalyticsDb('CallFilterSqlBuilder: метрики и теги', (getDb) => {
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
        await db.metricGroup({ groupId: 1, projectId: 'p1' });
        // обычная метрика 0..10 и штрафная -10..0
        await db.metric({ metricId: 10, projectId: 'p1', groupId: 1, minScore: 0, maxScore: 10 });
        await db.metric({ metricId: 11, projectId: 'p1', groupId: 1, minScore: -10, maxScore: 0 });
        await db.tag({
            tagId: 1,
            projectId: 'p1',
            values: [
                { tagValueId: 100, value: 'Горячий' },
                { tagValueId: 101, value: 'Тёплый' },
                { tagValueId: 102, value: 'Холодный' },
            ],
        });
        for (const id of [1, 2, 3, 4]) {
            await db.call({ callId: id, projectId: 'p1', totalScore: 50, maxScore: 100 });
        }
        // звонок 1: метрика 10 = 10/10 (выполнена), штраф 11 = 0 (выполнена)
        await db.metricScore({ callId: 1, metricId: 10, scoreValue: 10, maxScore: 10 });
        await db.metricScore({ callId: 1, metricId: 11, scoreValue: 0, maxScore: 0 });
        // звонок 2: метрика 10 = 4/10, штраф 11 = -10 (не выполнена, 0%)
        await db.metricScore({ callId: 2, metricId: 10, scoreValue: 4, maxScore: 10 });
        await db.metricScore({ callId: 2, metricId: 11, scoreValue: -10, maxScore: 0 });
        // звонок 3: метрика 10 - исключение
        await db.metricScore({
            callId: 3,
            metricId: 10,
            scoreValue: 0,
            maxScore: 10,
            isException: true,
        });
        await db.groupScore({ callId: 1, groupId: 1, scoreSum: 10, scoreSumMax: 10 });
        await db.groupScore({ callId: 2, groupId: 1, scoreSum: 2, scoreSumMax: 10 });
        // теги: 1 - {100,101}, 2 - {101}, 3 - {102}, 4 - нет
        await db.callTag(1, 100);
        await db.callTag(1, 101);
        await db.callTag(2, 101);
        await db.callTag(3, 102);
    });

    it('status failed / passed / exception', async () => {
        const db = getDb();
        expect(await find(db, { metrics: [{ metricId: '10', status: 'failed' }] })).toEqual([2]);
        expect(await find(db, { metrics: [{ metricId: '10', status: 'passed' }] })).toEqual([1]);
        expect(await find(db, { metrics: [{ metricId: '10', status: 'exception' }] })).toEqual([3]);
    });

    it('scorePercent метрики, в том числе штрафной -10..0', async () => {
        const db = getDb();
        expect(
            await find(db, { metrics: [{ metricId: '10', scorePercent: { min: 50 } }] }),
        ).toEqual([1]);
        expect(
            await find(db, { metrics: [{ metricId: '11', scorePercent: { max: 10 } }] }),
        ).toEqual([2]);
        expect(await find(db, { metrics: [{ metricId: '11', status: 'failed' }] })).toEqual([2]);
        expect(await find(db, { metrics: [{ metricId: '11', status: 'passed' }] })).toEqual([1]);
    });

    it('исключение не попадает в диапазоны балла', async () => {
        expect(await find(getDb(), { metrics: [{ metricId: '10', score: { max: 5 } }] })).toEqual([
            2,
        ]);
    });

    it('несколько метрик - И', async () => {
        const db = getDb();
        expect(
            await find(db, {
                metrics: [
                    { metricId: '10', score: { max: 5 } },
                    { metricId: '11', status: 'failed' },
                ],
            }),
        ).toEqual([2]);
        expect(
            await find(db, {
                metrics: [
                    { metricId: '10', status: 'passed' },
                    { metricId: '11', status: 'failed' },
                ],
            }),
        ).toEqual([]);
    });

    it('metricGroups: балл группы в процентах', async () => {
        const db = getDb();
        expect(
            await find(db, { metricGroups: [{ groupId: '1', scorePercent: { max: 50 } }] }),
        ).toEqual([2]);
        expect(
            await find(db, { metricGroups: [{ groupId: '1', scorePercent: { min: 50 } }] }),
        ).toEqual([1]);
    });

    it('tags anyOf', async () => {
        expect(await find(getDb(), { tags: { anyOf: ['100', '102'] } })).toEqual([1, 3]);
    });

    it('tags allOf: звонок с несколькими значениями одного тега', async () => {
        const db = getDb();
        expect(await find(db, { tags: { allOf: ['100', '101'] } })).toEqual([1]);
        expect(await find(db, { tags: { allOf: ['101'] } })).toEqual([1, 2]);
    });

    it('tags noneOf: звонки без значений тоже подходят', async () => {
        expect(await find(getDb(), { tags: { noneOf: ['100', '102'] } })).toEqual([2, 4]);
    });

    it('комбинация anyOf + noneOf + метрика', async () => {
        expect(
            await find(getDb(), {
                tags: { anyOf: ['101'], noneOf: ['100'] },
                metrics: [{ metricId: '10', status: 'failed' }],
            }),
        ).toEqual([2]);
    });
});
