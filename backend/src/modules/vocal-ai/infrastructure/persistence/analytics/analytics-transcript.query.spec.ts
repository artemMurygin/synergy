import { beforeEach, expect, it } from 'vitest';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { getTranscriptFragment } from './analytics-transcript.query';

describeWithAnalyticsDb('getTranscriptFragment', (getDb) => {
    const indexes = (t: Awaited<ReturnType<typeof getTranscriptFragment>>): number[] =>
        t === 'not_loaded' ? [] : t.lines.map((l) => l.index);

    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1' });
        await db.metric({ metricId: 10, projectId: 'p1' });
        await db.call({ callId: 1, projectId: 'p1' });
        for (let i = 0; i < 30; i++) {
            await db.transcriptLine({
                callId: 1,
                lineIndex: i,
                text: i === 20 ? 'Обсудим рассрочку подробнее' : `Реплика номер ${String(i)}`,
            });
        }
        // line_id = callId * 1000 + lineIndex
        await db.metricScore({
            callId: 1,
            metricId: 10,
            scoreValue: 5,
            maxScore: 10,
            citations: [1005, 1007, 1025],
        });
    });

    it('around_metric: реплики вокруг цитат, пересекающиеся окна объединяются', async () => {
        const t = await getTranscriptFragment(getDb().pool, 1, {
            mode: 'around_metric',
            metricId: '10',
            window: 2,
        });
        expect(indexes(t)).toEqual([3, 4, 5, 6, 7, 8, 9, 23, 24, 25, 26, 27]);
        expect(t).toEqual(expect.objectContaining({ truncated: false, totalLines: 30 }));
    });

    it('around_query: реплики вокруг слова из запроса', async () => {
        const t = await getTranscriptFragment(getDb().pool, 1, {
            mode: 'around_query',
            query: 'рассрочка',
            window: 1,
        });
        expect(indexes(t)).toEqual([19, 20, 21]);
    });

    it('around_metric: метрика без цитат -> пустой фрагмент', async () => {
        await getDb().exec(`UPDATE vocal_ai_call_metric_scores SET citations = '{}'`);
        const t = await getTranscriptFragment(getDb().pool, 1, {
            mode: 'around_metric',
            metricId: '10',
            window: 2,
        });
        expect(indexes(t)).toEqual([]);
    });

    it('full: до 400 реплик с признаком усечения', async () => {
        const db = getDb();
        await db.call({ callId: 2, projectId: 'p1' });
        await db.exec(
            `INSERT INTO vocal_ai_call_transcript_lines
               (call_id, line_index, line_id, speaker_name, speaker_role,
                start_time_seconds, end_time_seconds, text)
             SELECT 2, g, 2000 + g, 'С', 'manager', g, g + 1, 'реплика ' || g
             FROM generate_series(0, 449) g`,
        );
        const t = await getTranscriptFragment(db.pool, 2, { mode: 'full', window: 2 });
        expect(t).toEqual(expect.objectContaining({ truncated: true, totalLines: 450 }));
        expect(indexes(t)).toHaveLength(400);
    });

    it('around_*: не более 60 реплик', async () => {
        const db = getDb();
        await db.call({ callId: 3, projectId: 'p1' });
        await db.exec(
            `INSERT INTO vocal_ai_call_transcript_lines
               (call_id, line_index, line_id, speaker_name, speaker_role,
                start_time_seconds, end_time_seconds, text)
             SELECT 3, g, 3000 + g, 'С', 'manager', g, g + 1, 'рассрочка ' || g
             FROM generate_series(0, 99) g`,
        );
        const t = await getTranscriptFragment(db.pool, 3, {
            mode: 'around_query',
            query: 'рассрочка',
            window: 1,
        });
        expect(indexes(t)).toHaveLength(60);
        expect(t).toEqual(expect.objectContaining({ truncated: true }));
    });

    it('detail_synced_at IS NULL -> not_loaded', async () => {
        const db = getDb();
        await db.call({ callId: 4, projectId: 'p1', detailSynced: false });
        expect(await getTranscriptFragment(db.pool, 4, { mode: 'full', window: 2 })).toBe(
            'not_loaded',
        );
    });
});
