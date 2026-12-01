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

    it('projectId и spaceId вне разделов при любом наборе разделов', async () => {
        const db = getDb();
        await db.space(11);
        await db.space(22);
        await db.project({ projectId: 'p2', spaceId: 11 });
        await db.project({ projectId: 'p3' });
        await db.call({ callId: 10, projectId: 'p2', spaceId: 22 });
        await db.call({ callId: 11, projectId: 'p3', spaceId: 22 });
        await db.call({ callId: 12, projectId: 'p3' });

        for (const sections of [['metrics'], ['main'], ['tags', 'summaries']] as const) {
            const r = await getSections(
                db.pool,
                10,
                CallSectionsSpec.create({ sections: [...sections] }),
            );
            expect(r).toMatchObject({ projectId: 'p2', spaceId: '11' });
            expect(r?.sections).not.toHaveProperty('spaceId');
        }
        const none = await getSections(db.pool, 1, CallSectionsSpec.create({}));
        expect(none).toMatchObject({ projectId: 'p1', spaceId: null });
        // пространство проекта важнее пространства звонка; иначе берётся пространство звонка
        const fromCall = await getSections(db.pool, 11, CallSectionsSpec.create({}));
        expect(fromCall?.spaceId).toBe('22');
        const nothing = await getSections(db.pool, 12, CallSectionsSpec.create({}));
        expect(nothing?.spaceId).toBeNull();
    });
});
