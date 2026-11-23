import { beforeEach, expect, it } from 'vitest';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { loadSnippets } from './analytics-snippets.query';

describeWithAnalyticsDb('loadSnippets: фрагменты ts_headline', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1' });
        await db.metric({ metricId: 10, projectId: 'p1' });
        await db.summaryType({ summaryTypeId: 1, projectId: 'p1' });
        await db.summaryType({ summaryTypeId: 2, projectId: 'p1' });
        for (const id of [1, 2, 3]) {
            await db.call({ callId: id, projectId: 'p1' });
        }
    });

    it('находит словоформу и указывает источник', async () => {
        const db = getDb();
        await db.summary({ callId: 1, summaryTypeId: 1, summaryText: 'Клиент обсуждал рассрочку' });
        await db.metricScore({
            callId: 1,
            metricId: 10,
            scoreValue: 5,
            maxScore: 10,
            reason: 'Менеджер не предложил рассрочки',
        });
        await db.transcriptLine({ callId: 1, lineIndex: 0, text: 'Есть ли рассрочка на год?' });
        const result = await loadSnippets(db.pool, [1], {
            query: 'рассрочка',
            in: ['summaries', 'metric_reasons', 'transcript'],
        });
        const snippets = result.get(1) ?? [];
        expect(snippets.map((s) => s.source).sort()).toEqual([
            'metric_reason',
            'summary',
            'transcript',
        ]);
        expect(snippets.every((s) => /рассроч/i.test(s.text))).toBe(true);
    });

    it('не больше 3 фрагментов на звонок и не длиннее 160 символов', async () => {
        const db = getDb();
        const long = `${'слово '.repeat(120)}рассрочка ${'слово '.repeat(120)}`;
        await db.summary({ callId: 1, summaryTypeId: 1, summaryText: long });
        await db.summary({ callId: 1, summaryTypeId: 2, summaryText: long });
        for (let i = 0; i < 5; i++) {
            await db.transcriptLine({
                callId: 1,
                lineIndex: i,
                text: `рассрочка номер ${String(i)}`,
            });
        }
        const result = await loadSnippets(db.pool, [1], {
            query: 'рассрочка',
            in: ['summaries', 'transcript'],
        });
        const snippets = result.get(1) ?? [];
        expect(snippets).toHaveLength(3);
        expect(snippets.every((s) => s.text.length <= 160)).toBe(true);
    });

    it('строит фрагменты только для переданных звонков', async () => {
        const db = getDb();
        await db.transcriptLine({ callId: 1, lineIndex: 0, text: 'рассрочка' });
        await db.transcriptLine({ callId: 2, lineIndex: 0, text: 'рассрочка' });
        const result = await loadSnippets(db.pool, [2], { query: 'рассрочка', in: ['transcript'] });
        expect([...result.keys()]).toEqual([2]);
    });

    it('ищет только в выбранных типах саммари и в заданных источниках', async () => {
        const db = getDb();
        await db.summary({ callId: 1, summaryTypeId: 1, summaryText: 'рассрочка в первом' });
        await db.summary({ callId: 1, summaryTypeId: 2, summaryText: 'рассрочка во втором' });
        await db.transcriptLine({ callId: 1, lineIndex: 0, text: 'рассрочка в транскрипции' });
        const result = await loadSnippets(db.pool, [1], {
            query: 'рассрочка',
            in: ['summaries'],
            summaryTypeIds: ['2'],
        });
        const snippets = result.get(1) ?? [];
        expect(snippets).toHaveLength(1);
        expect(snippets[0]?.text).toContain('втором');
    });

    it('пустой список звонков - пустой результат', async () => {
        const result = await loadSnippets(getDb().pool, [], { query: 'x', in: ['transcript'] });
        expect(result.size).toBe(0);
    });
});
