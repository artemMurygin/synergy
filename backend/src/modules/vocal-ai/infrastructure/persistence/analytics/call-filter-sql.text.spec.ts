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

describeWithAnalyticsDb('CallFilterSqlBuilder: полнотекстовый поиск', (getDb) => {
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
        await db.metric({ metricId: 10, projectId: 'p1' });
        await db.summaryType({ summaryTypeId: 1, projectId: 'p1' });
        await db.summaryType({ summaryTypeId: 2, projectId: 'p1' });
        for (const id of [1, 2, 3, 4]) {
            await db.call({ callId: id, projectId: 'p1' });
        }
        await db.transcriptLine({
            callId: 1,
            lineIndex: 0,
            text: 'Клиент спрашивает про рассрочку на обучение',
        });
        await db.transcriptLine({
            callId: 2,
            lineIndex: 0,
            text: 'Можно оформить рассрочки на год, без банкротства',
        });
        await db.transcriptLine({ callId: 3, lineIndex: 0, text: 'Обсудили оплату сразу' });
        await db.summary({
            callId: 1,
            summaryTypeId: 1,
            summaryText: 'Менеджер предложил аттестат',
        });
        await db.summary({
            callId: 3,
            summaryTypeId: 2,
            summaryText: 'Клиент спросил про аттестат',
        });
        await db.metricScore({
            callId: 4,
            metricId: 10,
            scoreValue: 3,
            maxScore: 10,
            reason: 'Не предложил рассрочку',
            recommendations: 'Предлагайте скидку',
        });
    });

    it('транскрипция: словоформа находит словоформу', async () => {
        expect(await find(getDb(), { text: { query: 'рассрочка', in: ['transcript'] } })).toEqual([
            1, 2,
        ]);
    });

    it('саммари с фильтром по типам', async () => {
        const db = getDb();
        expect(await find(db, { text: { query: 'аттестат', in: ['summaries'] } })).toEqual([1, 3]);
        expect(
            await find(db, {
                text: { query: 'аттестат', in: ['summaries'], summaryTypeIds: ['1'] },
            }),
        ).toEqual([1]);
    });

    it('обоснования и рекомендации метрик', async () => {
        const db = getDb();
        expect(await find(db, { text: { query: 'рассрочка', in: ['metric_reasons'] } })).toEqual([
            4,
        ]);
        expect(await find(db, { text: { query: 'скидка', in: ['metric_reasons'] } })).toEqual([4]);
    });

    it('ИЛИ между источниками', async () => {
        expect(
            await find(getDb(), {
                text: { query: 'рассрочка', in: ['transcript', 'metric_reasons'] },
            }),
        ).toEqual([1, 2, 4]);
    });

    it('кавычки и -слово', async () => {
        const db = getDb();
        expect(await find(db, { text: { query: '"оплату сразу"', in: ['transcript'] } })).toEqual([
            3,
        ]);
        expect(
            await find(db, { text: { query: 'рассрочка -банкротство', in: ['transcript'] } }),
        ).toEqual([1]);
    });

    it('сочетается с другими условиями через И', async () => {
        expect(
            await find(getDb(), {
                text: { query: 'рассрочка', in: ['transcript'] },
                callTypes: ['nonexistent'],
            }),
        ).toEqual([]);
    });
});
