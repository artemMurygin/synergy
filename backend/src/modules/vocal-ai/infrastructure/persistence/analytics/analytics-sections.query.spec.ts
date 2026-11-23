import { beforeEach, expect, it } from 'vitest';
import { CallSectionsSpec } from '../../../domain/analytics/call-sections-spec.value-object';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { getSections } from './analytics-sections.query';

describeWithAnalyticsDb('getSections', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1' });
        await db.metricGroup({ groupId: 5, projectId: 'p1', name: 'Выявление потребности' });
        await db.metric({
            metricId: 10,
            projectId: 'p1',
            title: 'Приветствие',
            groupId: 5,
        });
        await db.tag({
            tagId: 7,
            projectId: 'p1',
            title: 'Результат',
            values: [{ tagValueId: 71, value: 'Записан' }],
        });
        await db.summaryType({ summaryTypeId: 3, projectId: 'p1', title: 'Итог' });
        await db.call({ callId: 1, projectId: 'p1', totalScore: 8, maxScore: 10 });
        await db.metricScore({
            callId: 1,
            metricId: 10,
            scoreValue: 7,
            maxScore: 10,
            reason: 'Поздоровался',
        });
        await db.groupScore({ callId: 1, groupId: 5, scoreSum: 7, scoreSumMax: 10 });
        await db.callTag(1, 71);
        await db.summary({ callId: 1, summaryTypeId: 3, summaryText: 'Клиент записан' });
        await db.transcriptLine({ callId: 1, lineIndex: 0, text: 'Здравствуйте' });
        await db.call({ callId: 2, projectId: 'p1', detailSynced: false });
    });

    it('только метрики: возвращает запрошенный раздел с названиями и баллами', async () => {
        const result = await getSections(
            getDb().pool,
            1,
            CallSectionsSpec.create({ sections: ['metrics'] }),
        );
        expect(result?.callId).toBe('1');
        expect(Object.keys(result?.sections ?? {})).toEqual(['metrics']);
        expect(result?.transcript).toBeUndefined();
        expect(result?.sections.metrics).toEqual([
            expect.objectContaining({
                metricId: '10',
                name: 'Приветствие',
                score: 7,
                maxScore: 10,
                reason: 'Поздоровался',
            }),
        ]);
    });

    it('основные поля, группы, теги, саммари', async () => {
        const result = await getSections(
            getDb().pool,
            1,
            CallSectionsSpec.create({ sections: ['main', 'groups', 'tags', 'summaries'] }),
        );
        expect(result?.sections.main).toEqual(
            expect.objectContaining({ projectId: 'p1', scorePercent: 80 }),
        );
        expect(result?.sections.groups).toEqual([
            expect.objectContaining({ name: 'Выявление потребности', scorePercent: 70 }),
        ]);
        expect(result?.sections.tags).toEqual([
            expect.objectContaining({ tagName: 'Результат', value: 'Записан' }),
        ]);
        expect(result?.sections.summaries).toEqual([
            expect.objectContaining({ type: 'Итог', text: 'Клиент записан' }),
        ]);
    });

    it('звонок не найден -> null', async () => {
        const result = await getSections(
            getDb().pool,
            999,
            CallSectionsSpec.create({ sections: ['main'] }),
        );
        expect(result).toBeNull();
    });

    it('транскрипция: детализация ещё не загружена -> not_loaded', async () => {
        const result = await getSections(
            getDb().pool,
            2,
            CallSectionsSpec.create({ sections: ['transcript'] }),
        );
        expect(result?.transcript).toBe('not_loaded');
    });

    it('транскрипция full для загруженного звонка', async () => {
        const result = await getSections(
            getDb().pool,
            1,
            CallSectionsSpec.create({ sections: ['transcript'] }),
        );
        expect(result?.transcript).toEqual({
            lines: [expect.objectContaining({ index: 0, text: 'Здравствуйте' })],
            truncated: false,
            totalLines: 1,
        });
    });
});
