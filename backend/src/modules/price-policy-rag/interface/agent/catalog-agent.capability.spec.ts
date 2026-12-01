import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage } from '@langchain/core/messages';
import { FakeListChatModel } from '@langchain/core/utils/testing';
import { describe, expect, it } from 'vitest';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { CATALOG_AGENT_CONFIG } from '../../price-policy-rag.config';
import { CATALOG_AGENT_DESCRIPTION, CATALOG_AGENT_SYSTEM_PROMPT } from './catalog-agent-prompt';
import {
    CATALOG_AGENT_STEP_LIMIT_TEXT,
    CATALOG_AGENT_TIMEOUT_TEXT,
    CatalogAgentCapability,
} from './catalog-agent.capability';
import type { CatalogToolsDeps } from './catalog-tools';

const deps = { responseMaxChars: 12_000 } as unknown as CatalogToolsDeps;
const ctx = { userId: 'u1', threadId: 't1', attachments: [] } as unknown as AgentRunContext;

/** Фейковая модель, которая отвечает с задержкой и умеет принимать инструменты. */
class SlowModel extends FakeListChatModel {
    bindTools(): this {
        return this;
    }
}

const slow = (ms: number): BaseChatModel => new SlowModel({ responses: ['поздно'], sleep: ms });

describe('CatalogAgentCapability', () => {
    const capability = new CatalogAgentCapability(deps, {} as BaseChatModel);

    it('name = catalog, mode = isolated', () => {
        expect(capability.name).toBe('catalog');
        expect(capability.mode).toBe('isolated');
    });

    it('даёт ровно два инструмента', () => {
        expect(Object.keys(capability.createTools(ctx)).sort()).toEqual([
            'get_details',
            'search_catalog',
        ]);
    });

    it('описание перечисляет темы и просит передавать критерии и source_id', () => {
        for (const topic of ['программ', 'курс', 'цен', 'форм', 'срок', 'вступительн']) {
            expect(CATALOG_AGENT_DESCRIPTION.toLowerCase()).toContain(topic);
        }
        expect(CATALOG_AGENT_DESCRIPTION).toContain('source_id');
        expect(CATALOG_AGENT_DESCRIPTION).toMatch(/критери/);
        expect(capability.description).toBe(CATALOG_AGENT_DESCRIPTION);
    });

    it('промпт описывает «Данные списка:», «Данные карточки:» и get_details с fields "all"', () => {
        const p = CATALOG_AGENT_SYSTEM_PROMPT;
        expect(p).toContain('Данные списка:');
        expect(p).toContain('Данные карточки:');
        expect(p).toContain('"group"');
        expect(p).toContain('"values"');
        expect(p).toContain('details.level');
        expect(p).toContain('«Курсы»');
        expect(p).toContain('fields:"all"');
    });

    it('служебные разделы добавляются только по явной просьбе в поручении', () => {
        const p = CATALOG_AGENT_SYSTEM_PROMPT;
        expect(p).toMatch(/«Данные списка:» и «Данные карточки:» добавляй только если[^\n]*просят/);
        expect(p).toMatch(/не добавляй[^\n]*служебн/i);
    });

    it('промпт содержит правила поведения и блок «Записи:»', () => {
        const p = CATALOG_AGENT_SYSTEM_PROMPT;
        expect(p).toContain('search_catalog');
        expect(p).toContain('get_details');
        expect(p).toContain('grade11');
        expect(p).toContain('relax_hints');
        expect(p).toContain('фасет');
        expect(p).toContain('exams');
        expect(p).toContain('приёмной комисс');
        expect(p).toContain('source_id');
        expect(p).toContain('Записи:');
        expect(p).toMatch(/не называй цен/i);
        expect(p).toMatch(/повторн\S* поиск/i);
        expect(p).toMatch(/русск/i);
    });

    it('количество записей не называется, курсы показываются всегда', () => {
        const p = CATALOG_AGENT_SYSTEM_PROMPT;
        expect(p).toMatch(/Количество записей[^\n]*не называй/);
        expect(p).toMatch(/related_courses[^\n]*всегда/);
        expect(p).toContain('таким отказом не являются');
        expect(p).toMatch(/has_more=true[^\n]*сначала покажи/);
    });

    it('лимит шагов берётся из CATALOG_AGENT_CONFIG', () => {
        expect(CATALOG_AGENT_CONFIG.maxSteps).toBe(10);
        expect(CATALOG_AGENT_CONFIG.timeoutMs).toBe(45_000);
    });

    it('по тайм-ауту возвращает текст о нехватке времени, а не исключение', async () => {
        const agent = new CatalogAgentCapability(deps, slow(500), { timeoutMs: 30 }).buildAgent(
            ctx,
        );
        const result = (await agent.invoke({
            messages: [{ role: 'user', content: 'сколько стоит бакалавриат' }],
        })) as { messages: { content: unknown }[] };
        const last = result.messages[result.messages.length - 1];
        expect(last.content).toBe(CATALOG_AGENT_TIMEOUT_TEXT);
        expect(CATALOG_AGENT_TIMEOUT_TEXT).toBe(
            'Не успел найти ответ за отведённое время, уточните запрос',
        );
    });

    it('превышение лимита шагов возвращает текст, а не исключение', async () => {
        class LoopingModel extends FakeListChatModel {
            bindTools(): this {
                return this;
            }

            override _generate(): Promise<never> {
                return Promise.resolve({
                    generations: [
                        {
                            text: '',
                            message: new AIMessage({
                                content: '',
                                tool_calls: [
                                    { id: 'c1', name: 'get_details', args: {}, type: 'tool_call' },
                                ],
                            }),
                        },
                    ],
                } as never);
            }
        }
        const agent = new CatalogAgentCapability(deps, new LoopingModel({ responses: ['x'] }), {
            maxSteps: 3,
            timeoutMs: 5000,
        }).buildAgent(ctx);
        const result = (await agent.invoke({
            messages: [{ role: 'user', content: 'найди' }],
        })) as { messages: { content: unknown }[] };
        expect(result.messages[result.messages.length - 1].content).toBe(
            CATALOG_AGENT_STEP_LIMIT_TEXT,
        );
    });

    it('быстрая модель отвечает без тайм-аута', async () => {
        const agent = new CatalogAgentCapability(deps, slow(1), { timeoutMs: 5000 }).buildAgent(
            ctx,
        );
        const result = (await agent.invoke({
            messages: [{ role: 'user', content: 'привет' }],
        })) as { messages: { content: unknown }[] };
        expect(result.messages[result.messages.length - 1].content).toBe('поздно');
    });
});
