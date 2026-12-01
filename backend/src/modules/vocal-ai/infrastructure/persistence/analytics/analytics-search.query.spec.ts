import { beforeEach, expect, it } from 'vitest';
import { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { SearchSpec } from '../../../domain/analytics/search-spec.value-object';
import { describeWithAnalyticsDb } from './analytics-test-db';
import { searchCalls } from './analytics-search.query';

describeWithAnalyticsDb('searchCalls', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1', title: 'Проект один' });
        await db.metricGroup({ groupId: 100, projectId: 'p1', name: 'Группа А' });
        await db.metric({ metricId: 10, projectId: 'p1', groupId: 100, title: 'Приветствие' });
        await db.tag({
            tagId: 1,
            projectId: 'p1',
            title: 'Результат',
            values: [{ tagValueId: 11, value: 'Продажа' }],
        });
        await db.summaryType({ summaryTypeId: 1, projectId: 'p1', title: 'Краткое' });
        for (let i = 1; i <= 5; i++) {
            await db.call({
                callId: i,
                projectId: 'p1',
                manager: 'Тестов Тест',
                callCreatedAt: new Date(`2026-03-0${String(i)}T09:00:00Z`),
                durationSeconds: 100 * i,
                totalScore: i * 10,
                maxScore: 100,
            });
        }
        await db.callTag(5, 11);
        await db.metricScore({ callId: 5, metricId: 10, scoreValue: 7, maxScore: 10 });
        await db.groupScore({ callId: 5, groupId: 100, scoreSum: 7, scoreSumMax: 10 });
        await db.summary({ callId: 5, summaryTypeId: 1, summaryText: 'Звонок про оплату' });
    });

    it('по умолчанию компактен: без тегов/метрик и без номеров клиентов', async () => {
        const { calls, total } = await searchCalls(
            getDb().pool,
            CallFilter.create({}),
            SearchSpec.create({}),
        );
        expect(total).toBe(5);
        expect(calls[0]).toMatchObject({
            id: '5',
            projectId: 'p1',
            projectTitle: 'Проект один',
            employee: 'Тестов Тест',
            durationSeconds: 500,
            scorePercent: 50,
            problem: false,
        });
        expect(calls[0]?.tags).toBeUndefined();
        expect(calls[0]?.metrics).toBeUndefined();
        expect(calls[0]?.snippets).toBeUndefined();
        expect(JSON.stringify(calls)).not.toMatch(/phone|client_phone/i);
        expect(calls.map((c) => c.id)).toEqual(['5', '4', '3', '2', '1']);
        expect(calls[4]?.problem).toBe(true);
    });

    it('include добавляет теги, метрики, группы, саммари', async () => {
        const { calls } = await searchCalls(
            getDb().pool,
            CallFilter.create({}),
            SearchSpec.create({ include: ['tags', 'metrics', 'groups', 'summaries'], limit: 1 }),
        );
        expect(calls[0]?.tags).toEqual([
            { tagId: '1', tagName: 'Результат', valueId: '11', value: 'Продажа' },
        ]);
        expect(calls[0]?.metrics).toEqual([
            { metricId: '10', name: 'Приветствие', score: 7, maxScore: 10 },
        ]);
        expect(calls[0]?.groups).toEqual([{ groupId: '100', name: 'Группа А', scorePercent: 70 }]);
        expect(calls[0]?.summaries).toEqual([
            { typeId: '1', type: 'Краткое', text: 'Звонок про оплату' },
        ]);
    });

    it('пагинация, сортировка по баллу; total не зависит от limit', async () => {
        const db = getDb();
        const page1 = await searchCalls(
            db.pool,
            CallFilter.create({}),
            SearchSpec.create({ sort: { by: 'score', dir: 'asc' }, limit: 2, offset: 0 }),
        );
        const page2 = await searchCalls(
            db.pool,
            CallFilter.create({}),
            SearchSpec.create({ sort: { by: 'score', dir: 'asc' }, limit: 2, offset: 2 }),
        );
        expect(page1.calls.map((c) => c.id)).toEqual(['1', '2']);
        expect(page2.calls.map((c) => c.id)).toEqual(['3', '4']);
        expect(page1.total).toBe(5);
        expect(page2.total).toBe(5);
    });

    it('фильтр сужает total', async () => {
        const { calls, total } = await searchCalls(
            getDb().pool,
            CallFilter.create({ tags: { anyOf: ['11'] } }),
            SearchSpec.create({}),
        );
        expect(total).toBe(1);
        expect(calls.map((c) => c.id)).toEqual(['5']);
    });

    it('текстовый запрос добавляет сниппеты только для страницы', async () => {
        const { calls, total } = await searchCalls(
            getDb().pool,
            CallFilter.create({ text: { query: 'оплата', in: ['summaries'] } }),
            SearchSpec.create({}),
        );
        expect(total).toBe(1);
        expect(calls[0]?.snippets?.[0]?.source).toBe('summary');
    });

    it('transcriptMatch: boolean только при поиске по расшифровке, без текста реплик', async () => {
        const db = getDb();
        await db.transcriptLine({ callId: 3, lineIndex: 0, text: 'СИНТЕТИЧЕСКАЯ_МЕТКА оплата' });
        await db.summary({ callId: 4, summaryTypeId: 1, summaryText: 'Звонок про оплату' });
        const both = await searchCalls(
            db.pool,
            CallFilter.create({ text: { query: 'оплата', in: ['summaries', 'transcript'] } }),
            SearchSpec.create({}),
        );
        const byId = new Map(both.calls.map((c) => [c.id, c]));
        expect(byId.get('3')?.transcriptMatch).toBe(true);
        expect(byId.get('4')?.transcriptMatch).toBe(false);
        expect(byId.get('4')?.snippets?.map((s) => s.source)).toEqual(['summary']);
        expect(byId.get('3')?.snippets ?? []).toEqual([]);
        expect(JSON.stringify(both.calls)).not.toContain('СИНТЕТИЧЕСКАЯ_МЕТКА');

        const onlyTranscript = await searchCalls(
            db.pool,
            CallFilter.create({ text: { query: 'оплата', in: ['transcript'] } }),
            SearchSpec.create({}),
        );
        expect(onlyTranscript.calls).toHaveLength(1);
        expect(onlyTranscript.calls[0]?.transcriptMatch).toBe(true);
        expect(onlyTranscript.calls[0]?.snippets).toBeUndefined();

        const noTranscript = await searchCalls(
            db.pool,
            CallFilter.create({ text: { query: 'оплата', in: ['summaries'] } }),
            SearchSpec.create({}),
        );
        expect(noTranscript.calls[0]).not.toHaveProperty('transcriptMatch');
    });

    it('spaceId: проект важнее звонка, иначе пространство звонка, иначе null', async () => {
        const db = getDb();
        await db.space(7);
        await db.space(8);
        await db.project({ projectId: 'p2', title: 'Проект два', spaceId: 7 });
        await db.call({ callId: 11, projectId: 'p2', spaceId: 8 });
        await db.call({ callId: 12, projectId: 'p1', spaceId: 8 });
        const { calls } = await searchCalls(
            db.pool,
            CallFilter.create({}),
            SearchSpec.create({ limit: 50 }),
        );
        const byId = new Map(calls.map((c) => [c.id, c]));
        expect(byId.get('11')?.spaceId).toBe('7');
        expect(byId.get('12')?.spaceId).toBe('8');
        expect(byId.get('1')?.spaceId).toBeNull();
    });
});
