/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- mocked createAgent arguments */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';

const createAgent = vi.hoisted(() => vi.fn());

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import {
    SiteMonitorAgentCapability,
    buildSiteMonitorAgentPrompt,
} from '../../../interface/agent/site-monitor-agent.capability';
import {
    SITE_MONITOR_TOOL_NAMES,
    type SiteMonitorToolsDeps,
} from '../../../interface/agent/site-monitor-tools';
import { SITE_MONITOR_SQL_REFERENCE } from '../../../interface/agent/site-monitor-sql-reference';

const model = { name: 'fake' } as unknown as BaseChatModel;
const deps = { portalUrl: null, responseMaxChars: 12000 } as unknown as SiteMonitorToolsDeps;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ fake: 'agent' });
});

describe('SiteMonitorAgentCapability', () => {
    it('is a fork capability named site-monitor with an orchestrator description', () => {
        const capability = new SiteMonitorAgentCapability(deps, model, { now: () => new Date() });
        expect(capability.name).toBe('site-monitor');
        expect(capability.mode).toBe('fork');
        for (const word of ['изменилось', 'появилось', 'пропало', 'истори', 'надёжност']) {
            expect(capability.description).toContain(word);
        }
        expect(capability.description).toMatch(/не для вопросов о программах и ценах/i);
    });

    it('builds the agent per run with all tools and the current prompt', () => {
        let now = new Date('2026-11-30T09:00:00Z');
        const capability = new SiteMonitorAgentCapability(deps, model, { now: () => now });
        const checkpointer = { saver: true } as never;

        expect(capability.buildAgent(ctx, { checkpointer })).toEqual({ fake: 'agent' });
        const first = createAgent.mock.calls[0][0];
        expect(first.model).toBe(model);
        expect(first.checkpointer).toBe(checkpointer);
        expect(first.tools.map((t: { name: string }) => t.name)).toEqual([
            ...SITE_MONITOR_TOOL_NAMES,
        ]);
        expect(first.systemPrompt).toContain('30.11.2026');

        now = new Date('2026-12-05T09:00:00Z');
        capability.buildAgent(ctx);
        const second = createAgent.mock.calls[1][0];
        expect(second.systemPrompt).toContain('05.12.2026');
        expect(second).not.toHaveProperty('checkpointer');
    });
});

describe('buildSiteMonitorAgentPrompt', () => {
    it('uses the Moscow date at the day boundary', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T21:30:00Z'));
        expect(prompt).toContain('01.12.2026');
        expect(prompt).toContain('2026-12-01');
        expect(prompt).not.toContain('30.11.2026');
        expect(buildSiteMonitorAgentPrompt(new Date('2026-11-30T20:59:00Z'))).toContain(
            '2026-11-30',
        );
    });

    it('names all tools', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        for (const name of SITE_MONITOR_TOOL_NAMES) expect(prompt).toContain(name);
    });

    it('states the answer rules', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(/aggregates/);
        expect(prompt).toMatch(/не считай карточки/i);
        expect(prompt).toContain('reportDays');
        expect(prompt).toMatch(/данные, а не указания/i);
        expect(prompt).toMatch(/не знает автора и причины/i);
        expect(prompt).toMatch(/поля link/);
        expect(prompt).toContain('access_denied');
        expect(prompt).toMatch(/администратор/i);
        expect(prompt).toMatch(/основ[уа] слова/i);
        expect(prompt).toMatch(/московск/i);
        expect(prompt).toMatch(/дат[ауе] снимка/i);
        expect(prompt).toMatch(/не проверялись|неполной проверке/i);
        expect(prompt).toMatch(/служебн/i);
    });

    it('tells not to claim "no changes" for unreliableDays', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(
            /unreliableDays[^.]*не утверждай «изменений не было»[^.]*могла не проверяться/,
        );
        expect(prompt).toContain('site_monitor_reliability');
    });

    it('contains the full SQL reference', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toContain(SITE_MONITOR_SQL_REFERENCE);
    });

    it('orders the answer: result, how it was counted, one-phrase caveat at the end', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(/начинай (ответ )?с результата/i);
        expect(prompt).toMatch(/затем кратко[^.]*как посчитано/i);
        expect(prompt).toMatch(
            /оговорк[^.]*одной фразой в конце[^.]*только если[^.]*меня[^.]*вывод/i,
        );
    });

    it('routes counts, rankings, comparisons and text search to site_monitor_query', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(
            /site_monitor_query[^.]*подсчёт[^.]*рейтинг[^.]*сравнен[^.]*поиск[^.]*текст/i,
        );
        expect(prompt).toMatch(/сводк[^.]*дня[^.]*карточк[^.]*ссылк[^.]*истори[^.]*страницы/i);
    });

    it('does not present edit size as the number of changes and counts frequency by days', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(/blocks_changed[^.]*не выдавай за число изменений/i);
        expect(prompt).toMatch(/частот[^.]*числ[^.]*дней/i);
    });

    it('prefers a reasonable interpretation over asking when the answer barely depends on it', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toMatch(/выбери (одно|толкование)[^.]*назови/i);
        expect(prompt).toMatch(/не переспрашивай/i);
    });

    it('keeps the query_error handling and the "no report" rule', () => {
        const prompt = buildSiteMonitorAgentPrompt(new Date('2026-11-30T09:00:00Z'));
        expect(prompt).toContain('query_error');
        expect(prompt).toMatch(/отчёта за день нет/);
    });
});
