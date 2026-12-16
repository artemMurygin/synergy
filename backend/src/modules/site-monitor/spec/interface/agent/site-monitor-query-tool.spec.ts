/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any -- tool answers are parsed JSON */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { RunAnalyticsQueryUseCase } from '../../../application/run-analytics-query.use-case';
import { testSettings } from '../../../application/test-doubles';
import { AnalyticsQueryError } from '../../../domain/errors';
import {
    createSiteMonitorTools,
    SITE_MONITOR_TOOL_NAMES,
    type SiteMonitorToolsDeps,
} from '../../../interface/agent/site-monitor-tools';
import {
    FakeAccess,
    FakeAnalyticsQuery,
    FakeSqlGuard,
    recordingLogger,
} from '../../support/analytics-doubles';

const SQL = 'select count(*) from sm_days';

function setup(options: { allowed?: boolean; max?: number } = {}): {
    guard: FakeSqlGuard;
    query: FakeAnalyticsQuery;
    tools: ReturnType<typeof createSiteMonitorTools>;
} {
    const guard = new FakeSqlGuard();
    const query = new FakeAnalyticsQuery();
    const useCase = new RunAnalyticsQueryUseCase(
        new FakeAccess(options.allowed ?? true),
        guard,
        query,
        testSettings,
        recordingLogger() as unknown as PinoLogger,
    );
    const deps = {
        runAnalyticsQuery: useCase,
        portalUrl: null,
        responseMaxChars: options.max ?? 12000,
    } as unknown as SiteMonitorToolsDeps;
    const tools = createSiteMonitorTools(
        deps,
        AgentRunContext.create({ userId: 'user-ctx', threadId: 't-1' }),
    );
    return { guard, query, tools };
}

async function call(tool: { invoke(i: unknown): Promise<unknown> }, input: unknown): Promise<any> {
    const result = await tool.invoke(input);
    return JSON.parse(typeof result === 'string' ? result : JSON.stringify(result));
}

describe('site_monitor_query', () => {
    it('is registered under its name with a description of when to use it', () => {
        const { tools } = setup();
        expect(SITE_MONITOR_TOOL_NAMES).toContain('site_monitor_query');
        expect(tools.siteMonitorQuery.name).toBe('site_monitor_query');
        for (const word of ['подсчёт', 'рейтинг', 'сравнен', 'текст', 'период']) {
            expect(tools.siteMonitorQuery.description).toContain(word);
        }
    });

    it('returns columns, rows, rowCount and truncated', async () => {
        const { query, tools } = setup();
        query.result = {
            columns: ['section', 'n'],
            rows: [
                ['/a', 3],
                ['/b', 1],
            ],
            rowCount: 2,
            truncated: false,
        };
        const out = await call(tools.siteMonitorQuery, { sql: SQL });
        expect(out).toEqual({
            columns: ['section', 'n'],
            rows: [
                ['/a', 3],
                ['/b', 1],
            ],
            rowCount: 2,
            truncated: false,
        });
        expect(query.calls[0].sql.text).toBe(SQL);
    });

    it('runs on behalf of the context user: access_denied without the right', async () => {
        const { guard, query, tools } = setup({ allowed: false });
        const out = await call(tools.siteMonitorQuery, { sql: SQL });
        expect(out).toEqual({ status: 'access_denied' });
        expect(guard.checked).toHaveLength(0);
        expect(query.calls).toHaveLength(0);
    });

    it('turns AnalyticsQueryError into query_error with its message', async () => {
        const { guard, tools } = setup();
        guard.failWith = new AnalyticsQueryError('rejected', 'недоступный объект: users');
        const out = await call(tools.siteMonitorQuery, { sql: 'select * from users' });
        expect(out).toEqual({ status: 'query_error', message: 'недоступный объект: users' });
    });

    it('turns a timeout into query_error', async () => {
        const { query, tools } = setup();
        query.failWith = new AnalyticsQueryError('timeout', 'превышено время запроса');
        const out = await call(tools.siteMonitorQuery, { sql: SQL });
        expect(out.status).toBe('query_error');
        expect(out.message).toContain('время');
    });

    it.each([['short'], ['x'.repeat(8001)]])('invalid length is invalid_input', async (sql) => {
        const { query, tools } = setup();
        const out = await call(tools.siteMonitorQuery, { sql });
        expect(out.status).toBe('invalid_input');
        expect(query.calls).toHaveLength(0);
    });

    it('invalid_input for a missing sql', async () => {
        const { tools } = setup();
        expect((await call(tools.siteMonitorQuery, {})).status).toBe('invalid_input');
    });

    it('cuts rows to the response budget and marks truncated with the original rowCount', async () => {
        const { query, tools } = setup({ max: 1500 });
        const rows = Array.from({ length: 200 }, (_v, i) => [`строка ${String(i)}`, i]);
        query.result = { columns: ['a', 'b'], rows, rowCount: 200, truncated: false };
        const out = await call(tools.siteMonitorQuery, { sql: SQL });
        expect(out.truncated).toBe(true);
        expect(out.rowCount).toBe(200);
        expect(out.rows.length).toBeGreaterThan(0);
        expect(out.rows.length).toBeLessThan(200);
        expect(JSON.stringify(out).length).toBeLessThanOrEqual(1500);
    });

    it('keeps truncated from the query when the limit of rows was hit', async () => {
        const { query, tools } = setup();
        query.result = { columns: ['n'], rows: [[1]], rowCount: 1, truncated: true };
        expect((await call(tools.siteMonitorQuery, { sql: SQL })).truncated).toBe(true);
    });
});
