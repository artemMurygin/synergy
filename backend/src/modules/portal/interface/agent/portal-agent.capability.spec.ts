import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AIMessage, SystemMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { fakeModel } from '@langchain/core/testing';
import { MemorySaver } from '@langchain/langgraph';
import { createAgent } from 'langchain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    assertSkillsPresent,
    createReadOnlySkillsMiddleware,
} from '../../../../shared/agent-skills';
import { PORTAL_AGENT_CONFIG } from '../../portal.config';
import { buildPortalAgentPrompt } from './portal-agent-prompt';
import {
    PORTAL_AGENT_REQUIRED_SKILLS,
    PORTAL_AGENT_SKILLS_DIR,
    PORTAL_AGENT_SKILL_SOURCES,
} from './portal-agent-skills';
import { PortalAgentCapability } from './portal-agent.capability';
import type { PortalToolsDeps } from './portal-tools';

const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

function systemText(messages: BaseMessage[]): string {
    const system = messages.find((message) => SystemMessage.isInstance(message));
    return typeof system?.content === 'string' ? system.content : JSON.stringify(system?.content);
}

function makeDeps(createProductExecute = vi.fn()): PortalToolsDeps {
    return {
        roles: { systemRoles: vi.fn(() => Promise.resolve(['admin'])) },
        logger: { error: vi.fn() },
        createProduct: { execute: createProductExecute },
    } as unknown as PortalToolsDeps;
}

describe('portal agent skills', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    it('requires catalog-changes and request-submission', () => {
        expect([...PORTAL_AGENT_REQUIRED_SKILLS].sort()).toEqual([
            'catalog-changes',
            'request-submission',
        ]);
    });

    it('finds the shipped skills', () => {
        expect(() => {
            assertSkillsPresent(PORTAL_AGENT_SKILLS_DIR, PORTAL_AGENT_REQUIRED_SKILLS);
        }).not.toThrow();
    });

    it('fails when a skill file is missing', () => {
        const dir = mkdtempSync(join(tmpdir(), 'portal-skills-'));
        dirs.push(dir);

        expect(() => {
            assertSkillsPresent(dir, PORTAL_AGENT_REQUIRED_SKILLS);
        }).toThrow(/catalog-changes/);
    });

    it('lists both skills in the prompt and lets the model read them', async () => {
        const model = fakeModel()
            .respondWithTools([
                {
                    name: 'read_file',
                    args: { file_path: '/catalog-changes/SKILL.md', limit: 1000 },
                },
            ])
            .respond(new AIMessage('прочитал'));
        const agent = createAgent({
            model,
            tools: [],
            systemPrompt: 'Базовый',
            middleware: createReadOnlySkillsMiddleware({
                rootDir: PORTAL_AGENT_SKILLS_DIR,
                sources: PORTAL_AGENT_SKILL_SOURCES,
            }),
        });

        const result = await agent.invoke({ messages: [{ role: 'user', content: 'создай' }] });

        const prompt = systemText(model.calls[0].messages);
        expect(prompt).toContain('/catalog-changes/SKILL.md');
        expect(prompt).toContain('/request-submission/SKILL.md');
        const toolMessage = result.messages.find((message) => ToolMessage.isInstance(message));
        expect(JSON.stringify(toolMessage?.content)).toContain('было');
    });
});

describe('PORTAL_AGENT_CONFIG', () => {
    it('uses haiku with low reasoning and prompt cache', () => {
        expect(PORTAL_AGENT_CONFIG.model).toMatchObject({
            name: 'anthropic/claude-haiku-5.5',
            reasoningEffort: 'low',
            promptCache: true,
        });
    });
});

describe('PortalAgentCapability', () => {
    const model = fakeModel().respond(new AIMessage('ok'));
    const capability = new PortalAgentCapability(makeDeps(), model, PORTAL_AGENT_SKILLS_DIR);

    it('is named portal, forks the chat history and lists the routing topics', () => {
        expect(capability.name).toBe('portal');
        expect(capability.mode).toBe('fork');
        expect(capability.description).toMatch(/что умеют агенты/i);
        expect(capability.description).toMatch(/каталог/i);
        expect(capability.description).toMatch(/заявк/i);
        expect(capability.description).toMatch(/статус/i);
        expect(capability.description).toMatch(/изменени/i);
    });

    it('builds an agent with the portal prompt and tools', async () => {
        const scripted = fakeModel().respond(new AIMessage('привет'));
        const built = new PortalAgentCapability(makeDeps(), scripted, PORTAL_AGENT_SKILLS_DIR);
        const bindTools = vi.spyOn(scripted, 'bindTools');

        await built.buildAgent(ctx).invoke({ messages: [{ role: 'user', content: 'привет' }] });

        const names = bindTools.mock.calls
            .flatMap(([tools]) => tools)
            .map((tool) => (tool as { name: string }).name);
        expect(names).toContain('create_product');
        expect(names).toContain('get_catalog');
        expect(systemText(scripted.calls[0].messages)).toContain(
            JSON.stringify(buildPortalAgentPrompt()).slice(1, -1),
        );
    });

    it('does not mutate after a card without confirmation and mutates after "да"', async () => {
        const createProduct = vi.fn(() => Promise.resolve({ id: 'p-1', slug: 'crm', name: 'CRM' }));
        const scripted = fakeModel()
            .respond(new AIMessage('Карточка: создать продукт CRM. Подтверждаете?'))
            .respondWithTools([{ name: 'create_product', args: { name: 'CRM' } }])
            .respond(new AIMessage('Продукт CRM создан'));
        const scenario = new PortalAgentCapability(
            makeDeps(createProduct),
            scripted,
            PORTAL_AGENT_SKILLS_DIR,
        );
        const agent = scenario.buildAgent(ctx, { checkpointer: new MemorySaver() });
        const config = { configurable: { thread_id: 't-1' } };

        await agent.invoke({ messages: [{ role: 'user', content: 'создай продукт CRM' }] }, config);
        expect(createProduct).not.toHaveBeenCalled();

        await agent.invoke({ messages: [{ role: 'user', content: 'да' }] }, config);
        expect(createProduct).toHaveBeenCalledTimes(1);
    });
});
