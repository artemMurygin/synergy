import { beforeAll, expect, it } from 'vitest';
import { AgentRunContext } from '../../shared/agent-capability';
import { OrgSnapshot } from './domain/analytics/org-snapshot';
import { DIMENSIONS } from './domain/analytics/dimensions';
import { AggregateCallsUseCase } from './application/analytics/aggregate-calls.use-case';
import { FakeOrgStructure } from './application/analytics/analytics-test-doubles';
import { GetCallSectionsUseCase } from './application/analytics/get-call-sections.use-case';
import { LookupReferenceUseCase } from './application/analytics/lookup-reference.use-case';
import { SearchCallsUseCase } from './application/analytics/search-calls.use-case';
import { createVocalAiSettings } from './infrastructure/config/vocal-ai-settings.test-support';
import { describeWithAnalyticsDb } from './infrastructure/persistence/analytics/analytics-test-db';
import { SlonikCallAnalyticsRepository } from './infrastructure/persistence/analytics/slonik-call-analytics.repository';
import { LOOKUP_KINDS } from './interface/agent/analytics-tool-schemas';
import { createVocalAiTools } from './interface/agent/vocal-ai-tools';

/**
 * Сквозная проверка утечки (design.md D6): уникальные метки в client, speaker_name и тексте
 * реплик не должны попасть ни в один ответ четырёх инструментов агента. Данные синтетические.
 * Пропускается без PROGRAMS_ETL_TEST_ADMIN_URL.
 */
const LABEL_CLIENT = 'zqxclientmark7431';
const LABEL_SPEAKER = 'zqxspeakermark7432';
const LABEL_LINE = 'zqxlinemark7433';
const LABELS = [LABEL_CLIENT, LABEL_SPEAKER, LABEL_LINE];
/** Слово из реплики для поиска: само по себе не метка. */
const SEARCH_WORD = 'гарантийный';
const BASE_URL = 'https://vocal.example.test/';

describeWithAnalyticsDb('VocalAI: утечка данных расшифровки и клиента', (getDb) => {
    const org = new FakeOrgStructure(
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
    const responses: string[] = [];

    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tools inferred
    const tools = () => {
        const query = new SlonikCallAnalyticsRepository(getDb().pool, createVocalAiSettings());
        return createVocalAiTools(
            {
                lookupReference: new LookupReferenceUseCase(query, org),
                aggregateCalls: new AggregateCallsUseCase(query, org),
                searchCalls: new SearchCallsUseCase(query, org),
                getCallSections: new GetCallSectionsUseCase(query),
                responseMaxChars: 200_000,
                webBaseUrl: BASE_URL,
                clock: { now: () => new Date() },
            },
            AgentRunContext.create({ userId: 'me', threadId: 'thread-1' }),
        );
    };

    async function run(
        tool: { invoke(input: never): Promise<unknown> },
        input: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        const raw = (await tool.invoke(input as never)) as string;
        responses.push(raw);
        return JSON.parse(raw) as Record<string, unknown>;
    }

    beforeAll(async () => {
        const db = getDb();
        await db.space(7);
        await db.project({ projectId: 'p1', title: 'Проект Альфа', spaceId: 7 });
        await db.metricGroup({ groupId: 1, projectId: 'p1', name: 'Выявление потребностей' });
        await db.metric({ metricId: 10, projectId: 'p1', title: 'Приветствие', groupId: 1 });
        await db.summaryType({ summaryTypeId: 5, projectId: 'p1', title: 'Итог' });
        await db.tag({
            tagId: 20,
            projectId: 'p1',
            title: 'Теплота',
            values: [{ tagValueId: 201, value: 'Горячий' }],
        });
        for (const id of [1, 2]) {
            await db.call({
                callId: id,
                projectId: 'p1',
                manager: 'Альфов Алексей',
                managerExternalId: 'alpha@example.test',
                client: LABEL_CLIENT,
                totalScore: id === 1 ? 80 : 40,
                maxScore: 100,
                scoredAt: new Date('2026-03-10T10:00:00Z'),
                field1: 'Канал А',
                spaceId: 7,
            });
            await db.callTag(id, 201);
            await db.metricScore({
                callId: id,
                metricId: 10,
                scoreValue: 5,
                maxScore: 10,
                reason: 'Менеджер поздоровался',
                recommendations: 'Улыбаться',
                citations: [id * 1000 + 1],
            });
            await db.groupScore({ callId: id, groupId: 1, scoreSum: 5, scoreSumMax: 10 });
            await db.summary({
                callId: id,
                summaryTypeId: 5,
                summaryText: 'Клиент обсуждал условия договора',
            });
        }
        for (let i = 0; i < 6; i++) {
            await db.transcriptLine({
                callId: 1,
                lineIndex: i,
                speakerName: LABEL_SPEAKER,
                text:
                    i === 3
                        ? `${LABEL_LINE} ${SEARCH_WORD} ремонт`
                        : `${LABEL_LINE} реплика номер ${String(i)}`,
            });
        }
    }, 60_000);

    it('lookup по каждому kind не отдаёт метки', async () => {
        const { vocalAiLookup } = tools();
        for (const kind of LOOKUP_KINDS) {
            const result = await run(vocalAiLookup, { kind, query: '' });
            expect(result.error, kind).toBeUndefined();
        }
    });

    it('aggregate по каждому измерению не отдаёт метки', async () => {
        const { vocalAiAggregate } = tools();
        for (const dimension of DIMENSIONS) {
            const result = await run(vocalAiAggregate, {
                groupBy: [dimension],
                measures: dimension === 'tag' ? ['calls', 'tag_share'] : ['calls'],
                metricId: '10',
                tagId: '20',
            });
            expect(result.error, dimension).toBeUndefined();
        }
    });

    it('search_calls: все include и каждый источник поиска, и все сразу', async () => {
        const { vocalAiSearchCalls } = tools();
        await run(vocalAiSearchCalls, {
            include: ['tags', 'metrics', 'groups', 'summaries'],
        });
        for (const source of [['summaries'], ['metric_reasons'], ['transcript']]) {
            const result = await run(vocalAiSearchCalls, {
                filter: { text: { query: 'договора', in: source } },
                include: ['tags', 'metrics', 'groups', 'summaries'],
            });
            expect(result.error, source.join()).toBeUndefined();
        }
        const all = await run(vocalAiSearchCalls, {
            filter: {
                text: { query: SEARCH_WORD, in: ['summaries', 'metric_reasons', 'transcript'] },
            },
            include: ['tags', 'metrics', 'groups', 'summaries'],
        });
        expect(all.error).toBeUndefined();
    });

    it('поиск по слову из реплики находит звонок с transcriptMatch и callUrl', async () => {
        const result = await run(tools().vocalAiSearchCalls, {
            filter: { text: { query: SEARCH_WORD, in: ['transcript'] } },
        });
        const calls = result.calls as Record<string, unknown>[];
        expect(result.total).toBe(1);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toEqual(
            expect.objectContaining({
                transcriptMatch: true,
                callUrl: 'https://vocal.example.test/space/7/project/p1/calls/1',
            }),
        );
        expect(calls[0]).not.toHaveProperty('snippets');
    });

    it('get_call по всем разделам не отдаёт метки', async () => {
        const result = await run(tools().vocalAiGetCall, {
            callId: 1,
            sections: ['main', 'metrics', 'groups', 'tags', 'summaries'],
        });
        expect(result.found).toBe(true);
        expect(result.callUrl).toBe('https://vocal.example.test/space/7/project/p1/calls/1');
    });

    it('ни одна метка не встречается ни в одном ответе', () => {
        expect(responses.length).toBeGreaterThan(20);
        const joined = responses.join('\n').toLowerCase();
        for (const label of LABELS) expect(joined).not.toContain(label);
    });
});
