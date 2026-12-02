import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import type { AggregateCallsUseCase } from '../../application/analytics/aggregate-calls.use-case';
import type { GetCallSectionsUseCase } from '../../application/analytics/get-call-sections.use-case';
import type { LookupReferenceUseCase } from '../../application/analytics/lookup-reference.use-case';
import type { SearchCallsUseCase } from '../../application/analytics/search-calls.use-case';
import type { AggregateRow } from '../../domain/analytics/analytics-results';
import { UnlinkedEmployees } from '../../domain/analytics/unlinked-employees';
import { FilterEcho } from '../../domain/analytics/filter-echo';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { AnalyticsQueryTimeoutError, CallNotFoundError } from '../../domain/errors';
import type { VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import type { ClockPort } from '../../domain/ports/clock.port';
import { VOCAL_AI_TOOL_NAMES, createVocalAiTools, type VocalAiToolsDeps } from './vocal-ai-tools';

const echo = FilterEcho.create({ employees: ['Иванов Иван'] });
const row = (calls: number, label = 'Иванов Иван'): AggregateRow => ({
    dimensions: { employee: 'm1' },
    labels: { employee: label },
    calls,
    measures: { avg_score_pct: 71.234 },
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- fixture shape is inferred
function createFixture(maxChars = 12000, now: Date = new Date('2026-11-30T22:30:00.000Z')) {
    const clock: ClockPort = { now: () => now };
    const lookupReference = {
        execute: vi.fn<LookupReferenceUseCase['execute']>().mockResolvedValue([]),
    };
    const aggregateCalls = { execute: vi.fn<AggregateCallsUseCase['execute']>() };
    const searchCalls = { execute: vi.fn<SearchCallsUseCase['execute']>() };
    const getCallSections = { execute: vi.fn<GetCallSectionsUseCase['execute']>() };
    // Test double: tools have no gateway dependency, so every method must stay uncalled.
    const gateway = {
        listCalls: vi.fn<VocalAiGatewayPort['listCalls']>(),
        getCallDetail: vi.fn<VocalAiGatewayPort['getCallDetail']>(),
    };
    const deps: VocalAiToolsDeps = {
        lookupReference: lookupReference as unknown as LookupReferenceUseCase,
        aggregateCalls: aggregateCalls as unknown as AggregateCallsUseCase,
        searchCalls: searchCalls as unknown as SearchCallsUseCase,
        getCallSections: getCallSections as unknown as GetCallSectionsUseCase,
        responseMaxChars: maxChars,
        webBaseUrl: 'https://vocal.example.com/',
        clock,
    };
    const ctx = AgentRunContext.create({ userId: 'me', threadId: 'thread-1' });
    const tools = createVocalAiTools(deps, ctx);
    return { lookupReference, aggregateCalls, searchCalls, getCallSections, gateway, tools };
}

async function call(
    tool: { invoke(input: never): Promise<unknown> },
    input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const raw = await tool.invoke(input as never);
    return JSON.parse(raw as string) as Record<string, unknown>;
}

function expectNoGatewayCalls(gateway: { listCalls: Mock; getCallDetail: Mock }): void {
    expect(gateway.listCalls).not.toHaveBeenCalled();
    expect(gateway.getCallDetail).not.toHaveBeenCalled();
}

describe('tool contracts', () => {
    it('exposes exactly the vocal-ai tools including get_current_time', () => {
        const { tools } = createFixture();
        const names = Object.values(tools).map((t) => t.name);
        expect(names.sort()).toEqual([...VOCAL_AI_TOOL_NAMES].sort());
        expect(names).not.toContain('list_calls');
        expect(names).not.toContain('get_call');
        expect(names).not.toContain('get_call_transcript');
        expect(names).not.toContain('get_call_stats');
    });

    it('describes the filter and gives an example in filter tools', () => {
        const { tools } = createFixture();
        for (const t of [tools.vocalAiAggregate, tools.vocalAiSearchCalls]) {
            expect(t.description).toContain('projectIds');
            expect(t.description).toContain('scorePercent');
            expect(t.description).toContain('Пример');
        }
        expect(tools.vocalAiLookup.description).toContain('Пример');
        expect(tools.vocalAiGetCall.description).toContain('Пример');
    });
});

describe('vocal_ai_lookup', () => {
    it('returns ids the filter accepts', async () => {
        const f = createFixture();
        f.lookupReference.execute.mockResolvedValue([
            { id: 'm1', name: 'Иванов Иван', kind: 'employee', extra: { calls: 12 } },
        ]);
        const result = await call(f.tools.vocalAiLookup, { kind: 'employee', query: 'Иванов' });
        expect(f.lookupReference.execute).toHaveBeenCalledWith('employee', 'Иванов', undefined);
        expect(result.items).toEqual([{ id: 'm1', name: 'Иванов Иван', calls: 12 }]);
        expectNoGatewayCalls(f.gateway);
    });

    it('turns invalid input into readable text without throwing', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiLookup, { kind: 'person', query: 'x' });
        expect(result.error).toContain('kind');
        expect(result.error).toContain('employee');
        expect(f.lookupReference.execute).not.toHaveBeenCalled();
    });
});

describe('vocal_ai_lookup: метрики', () => {
    it('отдаёт порядок и extra (scores, projectTitle, archived) из use case', async () => {
        const f = createFixture();
        f.lookupReference.execute.mockResolvedValue([
            {
                id: '10753',
                name: 'Озвучивание ЦИ',
                kind: 'metric',
                extra: { projectId: 'p1', projectTitle: 'Проект А', groupId: 'g1', scores: 120 },
            },
            {
                id: '9965',
                name: '[OLD] Озвучивание ЦИ',
                kind: 'metric',
                extra: {
                    projectId: 'p2',
                    projectTitle: null,
                    groupId: null,
                    scores: 0,
                    archived: 'yes',
                },
            },
        ]);
        const result = await call(f.tools.vocalAiLookup, { kind: 'metric', query: 'ЦИ' });
        expect(f.lookupReference.execute).toHaveBeenCalledWith('metric', 'ЦИ', undefined);
        expect(result.items).toEqual([
            {
                id: '10753',
                name: 'Озвучивание ЦИ',
                projectId: 'p1',
                projectTitle: 'Проект А',
                groupId: 'g1',
                scores: 120,
            },
            {
                id: '9965',
                name: '[OLD] Озвучивание ЦИ',
                projectId: 'p2',
                projectTitle: null,
                groupId: null,
                scores: 0,
                archived: 'yes',
            },
        ]);
    });

    it('описание объясняет порядок по релевантности и поля extra', () => {
        const { tools } = createFixture();
        const d = tools.vocalAiLookup.description;
        expect(d).toMatch(/релевантност/i);
        expect(d).toMatch(/числ[а-яё]* оценок/i);
        for (const field of ['scores', 'projectTitle', 'archived']) expect(d).toContain(field);
    });
});

describe('vocal_ai_aggregate: metricIds', () => {
    it('передаёт metricIds в спеку и echo use case', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ok',
            rows: [row(3)],
            totals: row(3),
            totalRows: 1,
            unsupportedProblemRuleProjects: [],
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const result = await call(f.tools.vocalAiAggregate, {
            groupBy: ['employee'],
            measures: ['calls', 'metric_avg_pct'],
            metricIds: ['10753', '14067'],
        });
        expect(result.error).toBeUndefined();
        const spec = f.aggregateCalls.execute.mock.calls[0][1];
        expect(spec.metricIds).toEqual(['10753', '14067']);
    });

    it('конфликт metricId и metricIds: понятный текст, хранилище не вызывается', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiAggregate, {
            measures: ['metric_avg_pct'],
            metricId: '10753',
            metricIds: ['14067'],
        });
        expect(String(result.error)).toContain('передайте metricId или metricIds, не оба');
        expect(f.aggregateCalls.execute).not.toHaveBeenCalled();
    });

    it('описание: metricIds для одной метрики в нескольких проектах и пример рейтинга', () => {
        const { tools } = createFixture();
        const d = tools.vocalAiAggregate.description;
        expect(d).toContain('metricIds');
        expect(d).toMatch(/нескольк[а-яё]* проект/i);
        expect(d).toContain('metric_fail_share');
        expect(d).toContain('minCalls');
        expect(d).toMatch(/"groupBy":\["employee"\]/);
        expect(d).toContain('"dir":"asc"');
        expect(d).toContain('"measures":["calls","metric_avg_pct","metric_fail_share"]');
    });
});

describe('vocal_ai_aggregate', () => {
    it('calls the use case and returns rows, totals, totalRows and echo', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ok',
            rows: [row(5)],
            totals: row(5, 'Итого'),
            totalRows: 1,
            unsupportedProblemRuleProjects: [],
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const result = await call(f.tools.vocalAiAggregate, {
            filter: {
                employees: ['Иванов Иван'],
                period: { from: '2026-01-01', to: '2026-01-31' },
            },
            groupBy: ['employee'],
            measures: ['calls', 'avg_score_pct'],
        });
        const [input, spec] = f.aggregateCalls.execute.mock.calls[0];
        expect(input.employees).toEqual(['Иванов Иван']);
        expect(input.period?.from).toBeInstanceOf(Date);
        expect(spec.groupBy).toEqual(['employee']);
        expect(result.totalRows).toBe(1);
        expect((result.rows as unknown[]).length).toBe(1);
        expect(result.totals).toBeDefined();
        expect(result.echo).toEqual({ employees: ['Иванов Иван'] });
        expect(JSON.stringify(result)).toContain('71.2');
        expectNoGatewayCalls(f.gateway);
    });

    it('fits the response into the char budget and flags truncation', async () => {
        const f = createFixture(800);
        const rows = Array.from({ length: 200 }, (_, i) => row(i, `Сотрудник ${String(i)}`));
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ok',
            rows,
            totals: row(1, 'Итого'),
            totalRows: 200,
            unsupportedProblemRuleProjects: [],
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const raw = (await f.tools.vocalAiAggregate.invoke({
            groupBy: ['employee'],
        } as never)) as string;
        expect(raw.length).toBeLessThanOrEqual(800);
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        expect(parsed.truncated).toBe(true);
        expect(parsed.total).toBe(200);
    });

    it('returns ambiguous candidates as text and does not fail', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ambiguous',
            name: 'Иванов',
            candidates: [
                { key: 'a', fullName: 'Иванов Иван', managerId: 'm1', projects: [], calls: 3 },
                { key: 'b', fullName: 'Иванов Пётр', managerId: 'm2', projects: [], calls: 4 },
            ],
        });
        const result = await call(f.tools.vocalAiAggregate, { filter: { employees: ['Иванов'] } });
        expect(result.status).toBe('ambiguous');
        expect(result.candidates).toHaveLength(2);
        expect(String(result.message)).toContain('Иванов');
    });

    it('returns not_found and org_structure_missing as readable answers', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValueOnce({
            kind: 'not_found',
            what: 'сотрудник',
            values: ['Ку'],
        });
        const notFound = await call(f.tools.vocalAiAggregate, { filter: { employees: ['Ку'] } });
        expect(notFound.status).toBe('not_found');
        expect(notFound.values).toEqual(['Ку']);

        f.aggregateCalls.execute.mockResolvedValueOnce({ kind: 'org_structure_missing' });
        const missing = await call(f.tools.vocalAiAggregate, { groupBy: ['department'] });
        expect(missing.status).toBe('org_structure_missing');
        expect(String(missing.message)).toContain('Оргструктура не загружена');
    });

    it('turns timeout into a hint to narrow the query', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockRejectedValue(new AnalyticsQueryTimeoutError());
        const result = await call(f.tools.vocalAiAggregate, {});
        expect(String(result.error)).toContain('слишком тяжёлый');
    });

    it('rejects an incompatible measure with the domain text, no use case call', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiAggregate, { measures: ['metric_avg_pct'] });
        expect(String(result.error)).toContain('Неподходящий показатель');
        expect(f.aggregateCalls.execute).not.toHaveBeenCalled();
    });

    it('rejects an extra field with a hint', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiAggregate, { filter: { manager: 'Иванов' } });
        expect(String(result.error)).toContain('лишнее поле');
        expect(f.aggregateCalls.execute).not.toHaveBeenCalled();
    });
});

describe('vocal_ai_search_calls', () => {
    it('returns calls, total and echo', async () => {
        const f = createFixture();
        f.searchCalls.execute.mockResolvedValue({
            kind: 'ok',
            calls: [
                {
                    id: '10',
                    callCreatedAt: '2026-01-10T10:00:00.000Z',
                    employee: 'Иванов Иван',
                    projectId: 'p1',
                    spaceId: null,
                    projectTitle: 'Проект',
                    scorePercent: 80,
                    durationSeconds: 120,
                    problem: false,
                    snippets: [{ source: 'summary', text: 'скидка' }],
                },
            ],
            total: 41,
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const result = await call(f.tools.vocalAiSearchCalls, {
            filter: { text: { query: 'скидка', in: ['transcript'] } },
            limit: 20,
        });
        const calls = result.calls as Record<string, unknown>[];
        expect(calls[0]).toMatchObject({ id: '10', employee: 'Иванов Иван', scorePct: 80 });
        expect(calls[0]).not.toHaveProperty('client');
        expect(result.total).toBe(41);
        expect(result.echo).toBeDefined();
        expectNoGatewayCalls(f.gateway);
    });

    it('rejects limit above 100', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiSearchCalls, { limit: 101 });
        expect(String(result.error)).toContain('limit');
        expect(f.searchCalls.execute).not.toHaveBeenCalled();
    });

    it('does not fail on ambiguous', async () => {
        const f = createFixture();
        f.searchCalls.execute.mockResolvedValue({ kind: 'ambiguous', name: 'Ив', candidates: [] });
        expect(
            (await call(f.tools.vocalAiSearchCalls, { filter: { employees: ['Ив'] } })).status,
        ).toBe('ambiguous');
    });
});

describe('vocal_ai_get_call', () => {
    it('returns requested sections', async () => {
        const f = createFixture();
        f.getCallSections.execute.mockResolvedValue({
            callId: '5',
            projectId: 'p1',
            spaceId: null,
            sections: { main: { projectId: 'p1' } },
        });
        const result = await call(f.tools.vocalAiGetCall, {
            callId: 5,
            sections: ['main', 'metrics'],
        });
        const [callId, spec] = f.getCallSections.execute.mock.calls[0];
        expect(callId).toEqual(new CallId(5));
        expect(spec.sections).toEqual(['main', 'metrics']);
        expect(result).toMatchObject({ found: true });
        expect(result).not.toHaveProperty('transcript');
        expectNoGatewayCalls(f.gateway);
    });

    it('turns CallNotFoundError into found=false text', async () => {
        const f = createFixture();
        f.getCallSections.execute.mockRejectedValue(new CallNotFoundError(new CallId(9)));
        const result = await call(f.tools.vocalAiGetCall, { callId: 9 });
        expect(result.found).toBe(false);
        expect(String(result.error)).toContain('не найден');
    });

    it('sections: ["transcript"] — ошибка входа с перечнем разделов, use case не вызывается', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiGetCall, { callId: 1, sections: ['transcript'] });
        expect(String(result.error)).toContain('summaries');
        expect(String(result.error)).toContain('metrics');
        expect(f.getCallSections.execute).not.toHaveBeenCalled();
    });

    it('параметр transcript — ошибка входа, use case не вызывается', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiGetCall, {
            callId: 1,
            transcript: { mode: 'full' },
        });
        expect(String(result.error)).toContain('transcript');
        expect(f.getCallSections.execute).not.toHaveBeenCalled();
    });
});

describe('описания инструментов', () => {
    it('не обещают транскрипцию как данные, поиск объясняет callUrl и transcriptMatch', () => {
        const { tools } = createFixture();
        for (const t of Object.values(tools)) expect(t.description).not.toMatch(/транскрипц/i);
        expect(tools.vocalAiSearchCalls.description).toContain('callUrl');
        expect(tools.vocalAiSearchCalls.description).toContain('transcriptMatch');
        expect(tools.vocalAiGetCall.description).toContain('callUrl');
    });
});

describe('callUrl и transcriptMatch', () => {
    const item = (over: Record<string, unknown>): never =>
        ({
            id: '10',
            callCreatedAt: null,
            employee: null,
            projectId: 'p1',
            spaceId: 's1',
            projectTitle: null,
            scorePercent: null,
            durationSeconds: null,
            problem: null,
            ...over,
        }) as never;

    it('search_calls отдаёт callUrl у каждого звонка, в том числе null, и transcriptMatch', async () => {
        const f = createFixture();
        f.searchCalls.execute.mockResolvedValue({
            kind: 'ok',
            calls: [
                item({ transcriptMatch: true }),
                item({ id: '11', spaceId: null, transcriptMatch: false }),
                item({ id: '12' }),
            ],
            total: 3,
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const result = await call(f.tools.vocalAiSearchCalls, {});
        const calls = result.calls as Record<string, unknown>[];
        expect(calls[0]).toMatchObject({
            callUrl: 'https://vocal.example.com/space/s1/project/p1/calls/10',
            transcriptMatch: true,
        });
        expect(calls[1]).toHaveProperty('callUrl', null);
        expect(calls[1]).toHaveProperty('transcriptMatch', false);
        expect(calls[2]).not.toHaveProperty('transcriptMatch');
        for (const c of calls) expect(c).not.toHaveProperty('spaceId');
    });

    it('get_call отдаёт callUrl рядом с callId, без spaceId', async () => {
        const f = createFixture();
        f.getCallSections.execute.mockResolvedValue({
            callId: '5',
            projectId: 'p1',
            spaceId: 's1',
            sections: { main: {} },
        });
        const result = await call(f.tools.vocalAiGetCall, { callId: 5 });
        expect(result.callId).toBe('5');
        expect(result.callUrl).toBe('https://vocal.example.com/space/s1/project/p1/calls/5');
        expect(result).not.toHaveProperty('spaceId');
        expect(result).not.toHaveProperty('projectId');
    });

    it('get_call: callUrl null, когда spaceId неизвестен', async () => {
        const f = createFixture();
        f.getCallSections.execute.mockResolvedValue({
            callId: '5',
            projectId: 'p1',
            spaceId: null,
            sections: {},
        });
        expect(await call(f.tools.vocalAiGetCall, { callId: 5 })).toHaveProperty('callUrl', null);
    });

    it('get_call: callUrl остаётся в ответе, усечённом по бюджету', async () => {
        const f = createFixture(600);
        f.getCallSections.execute.mockResolvedValue({
            callId: '5',
            projectId: 'p1',
            spaceId: 's1',
            sections: {
                metrics: Array.from({ length: 100 }, (_, i) => ({ name: `Метрика ${String(i)}` })),
            },
        });
        const result = await call(f.tools.vocalAiGetCall, { callId: 5, sections: ['metrics'] });
        expect(result.truncated).toBe(true);
        expect(result.callUrl).toBe('https://vocal.example.com/space/s1/project/p1/calls/5');
    });
});

describe('номер телефона в text.query', () => {
    it.each([['vocalAiSearchCalls' as const], ['vocalAiAggregate' as const]])(
        '%s возвращает error без total, totals и номера',
        async (name) => {
            const f = createFixture();
            const reject = new ArgumentInvalidError('поиск по номеру телефона не поддерживается');
            f.searchCalls.execute.mockRejectedValue(reject);
            f.aggregateCalls.execute.mockRejectedValue(reject);
            const result = await call(f.tools[name], {
                filter: { text: { query: '+7 (900) 000-00-00', in: ['summaries'] } },
            });
            expect(String(result.error)).toContain('номер');
            expect(result).not.toHaveProperty('total');
            expect(result).not.toHaveProperty('totals');
            expect(JSON.stringify(result)).not.toContain('900');
        },
    );
});

describe('employeeIds, excludeMe и unlinked', () => {
    it('aggregate передаёт employeeIds и excludeMe, актор берётся из ctx.userId', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ok',
            rows: [],
            totals: row(0, 'Итого'),
            totalRows: 0,
            unsupportedProblemRuleProjects: [],
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        await call(f.tools.vocalAiAggregate, {
            filter: { employeeIds: ['u1', 'u2'], excludeMe: true },
        });
        const [input, , actor] = f.aggregateCalls.execute.mock.calls[0];
        expect(input.employeeIds).toEqual(['u1', 'u2']);
        expect(input.excludeMe).toBe(true);
        expect(actor).toBe('me');
    });

    it('101 отдел: понятная ошибка, use case не вызывается', async () => {
        const f = createFixture();
        const departments = Array.from({ length: 101 }, (_, i) => `d${String(i)}`);
        const result = await call(f.tools.vocalAiSearchCalls, {
            filter: { departments },
        });
        expect(String(result.error)).toContain('departments');
        expect(f.searchCalls.execute).not.toHaveBeenCalled();
    });

    it('ok с unlinked: сотрудники по id и причине, отделы только числом', async () => {
        const f = createFixture();
        f.aggregateCalls.execute.mockResolvedValue({
            kind: 'ok',
            rows: [],
            totals: row(0, 'Итого'),
            totalRows: 0,
            unsupportedProblemRuleProjects: [],
            echo,
            unlinked: UnlinkedEmployees.create({
                employees: [{ id: 'u1', name: 'Иванов Иван', reason: 'no_email' }],
                departmentsWithoutEmailCount: 3,
            }),
        });
        const result = await call(f.tools.vocalAiAggregate, { filter: { employeeIds: ['u1'] } });
        expect(result.unlinked).toEqual({
            employees: [{ id: 'u1', name: 'Иванов Иван', reason: 'no_email' }],
            departmentsWithoutEmailCount: 3,
        });
    });

    it('ok без unlinked не добавляет поле', async () => {
        const f = createFixture();
        f.searchCalls.execute.mockResolvedValue({
            kind: 'ok',
            calls: [],
            total: 0,
            echo,
            unlinked: UnlinkedEmployees.empty(),
        });
        const result = await call(f.tools.vocalAiSearchCalls, {});
        expect(result).not.toHaveProperty('unlinked');
    });

    it('no_linked_employees: статус и сообщение без email и имён отдела', async () => {
        const f = createFixture();
        f.searchCalls.execute.mockResolvedValue({
            kind: 'no_linked_employees',
            unlinked: UnlinkedEmployees.create({
                employees: [{ id: 'u1', name: 'Иванов Иван', reason: 'email_not_in_calls' }],
                departmentsWithoutEmailCount: 4,
            }),
        });
        const result = await call(f.tools.vocalAiSearchCalls, {
            filter: { employeeIds: ['u1'], departments: ['d1'] },
        });
        expect(result.status).toBe('no_linked_employees');
        expect(result.unlinked).toEqual({
            employees: [{ id: 'u1', name: 'Иванов Иван', reason: 'email_not_in_calls' }],
            departmentsWithoutEmailCount: 4,
        });
        expect(JSON.stringify(result)).not.toContain('@');
    });
});

describe('get_current_time', () => {
    it('отдаёт московское время и периоды', async () => {
        const f = createFixture();
        const result = await call(f.tools.vocalAiGetCurrentTime, {});
        expect(result).toMatchObject({
            date: '2026-12-01',
            time: '01:30',
            weekday: 'вторник',
            timeZone: 'Europe/Moscow',
        });
        expect(result.periods).toMatchObject({
            lastWeek: { from: '2026-11-23', to: '2026-11-29' },
        });
    });

    it('время считается на каждый вызов', async () => {
        let now = new Date('2026-11-30T22:30:00.000Z');
        const f = createFixture();
        const tools = createVocalAiTools(
            {
                lookupReference: f.lookupReference as unknown as LookupReferenceUseCase,
                aggregateCalls: f.aggregateCalls as unknown as AggregateCallsUseCase,
                searchCalls: f.searchCalls as unknown as SearchCallsUseCase,
                getCallSections: f.getCallSections as unknown as GetCallSectionsUseCase,
                responseMaxChars: 12000,
                webBaseUrl: 'https://vocal.example.com/',
                clock: { now: () => now },
            },
            AgentRunContext.create({ userId: 'me', threadId: 't' }),
        );
        expect((await call(tools.vocalAiGetCurrentTime, {})).date).toBe('2026-12-01');
        now = new Date('2026-12-05T10:00:00.000Z');
        expect((await call(tools.vocalAiGetCurrentTime, {})).date).toBe('2026-12-05');
    });
});

describe('описания: отбор по людям и время', () => {
    it('фильтр описывает employeeIds, excludeMe, лимиты и запрет подбора по ФИО', () => {
        const { tools } = createFixture();
        for (const t of [tools.vocalAiAggregate, tools.vocalAiSearchCalls]) {
            expect(t.description).toContain('employeeIds');
            expect(t.description).toContain('excludeMe');
            expect(t.description).toContain('unlinked');
            expect(t.description).toMatch(/не подбирай.*по ФИО/i);
        }
    });

    it('get_current_time объясняет, когда его звать', () => {
        const { tools } = createFixture();
        expect(tools.vocalAiGetCurrentTime.description).toMatch(/относительн/i);
    });
});
