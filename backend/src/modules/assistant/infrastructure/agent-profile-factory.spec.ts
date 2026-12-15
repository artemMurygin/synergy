import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
    AgentRunContext,
    type AgentCapability,
    type AgentCapabilityMode,
    type CapabilityAgent,
} from '../../../shared/agent-capability';
import { ClientProfileRegistry, UnknownClientError } from '../application/client-profile-registry';
import type { ClientId } from '../../../shared/client/client-id';

const createDeepAgent = vi.hoisted(() => vi.fn());

vi.mock('deepagents', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createDeepAgent,
}));

import { AgentProfileFactory } from './agent-profile-factory';
import type { OrgStructurePort } from '../domain/ports/org-structure.port';
import { buildOrchestratorPrompt } from './orchestrator-prompt';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';

function toolNames(options: DeepAgentOptions): string[] {
    return (options.tools ?? []).map((entry) =>
        typeof entry === 'object' && entry !== null && 'name' in entry ? String(entry.name) : '',
    );
}

interface DeepAgentOptions {
    model: unknown;
    checkpointer: unknown;
    systemPrompt: string;
    tools?: unknown[];
    subagents: { name: string; description: string; runnable: unknown; mode?: string }[];
}

const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const checkpointer = {} as BaseCheckpointSaver;
const orgStructure: OrgStructurePort = {
    position: () => Promise.reject(new Error('unused')),
    employees: () => Promise.reject(new Error('unused')),
};
const orchestratorModel = { name: 'orchestrator' } as unknown as BaseChatModel;

interface FakeCapability extends AgentCapability {
    readonly buildAgent: Mock<AgentCapability['buildAgent']>;
    readonly built: CapabilityAgent;
}

function capability(name: string, mode: AgentCapabilityMode): FakeCapability {
    const built = { name: `${name}-agent` } as unknown as CapabilityAgent;
    return {
        name,
        description: `Описание ${name}`,
        mode,
        built,
        buildAgent: vi.fn<AgentCapability['buildAgent']>(() => built),
    };
}

describe('AgentProfileFactory', () => {
    const catalog = capability('catalog', 'isolated');
    const tasks = capability('tasks', 'fork');
    const meetings = capability('meetings', 'fork');
    const vocalAi = capability('vocal-ai', 'fork');
    const files = capability('files', 'fork');
    const presentations = capability('presentations', 'fork');
    const portal = capability('portal', 'fork');
    const siteMonitor = capability('site-monitor', 'fork');
    const recruiting = capability('recruiting', 'fork');
    const topLevelAgent = { name: 'orchestrator-agent' };

    function create(
        registry = new ClientProfileRegistry(),
        specWidgets?: boolean,
    ): AgentProfileFactory {
        return new AgentProfileFactory({
            specWidgets,
            registry,
            catalog,
            tasks,
            meetings,
            vocalAi,
            files,
            presentations,
            portal,
            siteMonitor,
            recruiting,
            logger: { error: vi.fn() },
            orgStructure,
            orchestratorModel,
            checkpointer,
        });
    }

    beforeEach(() => {
        createDeepAgent.mockReset();
        createDeepAgent.mockReturnValue(topLevelAgent);
        catalog.buildAgent.mockClear();
        tasks.buildAgent.mockClear();
        meetings.buildAgent.mockClear();
        vocalAi.buildAgent.mockClear();
        files.buildAgent.mockClear();
        presentations.buildAgent.mockClear();
        portal.buildAgent.mockClear();
        siteMonitor.buildAgent.mockClear();
        recruiting.buildAgent.mockClear();
    });

    describe.each<ClientId>(['manager-app', 'employee-app'])(
        'client %s (profile app)',
        (client) => {
            it('builds an orchestrator deep agent with its own checkpointer and the orchestrator model', () => {
                const agent = create().build(client, ctx);

                expect(agent).toBe(topLevelAgent);
                expect(createDeepAgent).toHaveBeenCalledTimes(1);
                const options = createDeepAgent.mock.calls[0][0] as DeepAgentOptions;
                expect(options.model).toBe(orchestratorModel);
                expect(options.checkpointer).toBe(checkpointer);
                expect(options.systemPrompt).toBe(
                    buildOrchestratorPrompt([
                        catalog,
                        tasks,
                        meetings,
                        vocalAi,
                        files,
                        presentations,
                        portal,
                        siteMonitor,
                        recruiting,
                    ]),
                );
                expect(toolNames(options)).toEqual(['get_my_org_structure', 'list_org_employees']);
            });

            it('wires catalog as isolated, tasks and meetings as fork subagents', () => {
                create().build(client, ctx);

                const { subagents } = createDeepAgent.mock.calls[0][0] as DeepAgentOptions;
                expect(subagents).toEqual([
                    {
                        name: 'catalog',
                        description: catalog.description,
                        runnable: catalog.built,
                        mode: 'isolated',
                    },
                    {
                        name: 'tasks',
                        description: tasks.description,
                        runnable: tasks.built,
                        mode: 'fork',
                    },
                    {
                        name: 'meetings',
                        description: meetings.description,
                        runnable: meetings.built,
                        mode: 'fork',
                    },
                    {
                        name: 'vocal-ai',
                        description: vocalAi.description,
                        runnable: vocalAi.built,
                        mode: 'fork',
                    },
                    {
                        name: 'files',
                        description: files.description,
                        runnable: files.built,
                        mode: 'fork',
                    },
                    {
                        name: 'presentations',
                        description: presentations.description,
                        runnable: presentations.built,
                        mode: 'fork',
                    },
                    {
                        name: 'portal',
                        description: portal.description,
                        runnable: portal.built,
                        mode: 'fork',
                    },
                    {
                        name: 'site-monitor',
                        description: siteMonitor.description,
                        runnable: siteMonitor.built,
                        mode: 'fork',
                    },
                    {
                        name: 'recruiting',
                        description: recruiting.description,
                        runnable: recruiting.built,
                        mode: 'fork',
                    },
                ]);
            });

            it('lists catalog, tasks, meetings, vocal-ai and files and not sheets_qa', () => {
                create().build(client, ctx);

                const { subagents } = createDeepAgent.mock.calls[0][0] as DeepAgentOptions;
                expect(subagents.map((s) => s.name)).toEqual([
                    'catalog',
                    'tasks',
                    'meetings',
                    'vocal-ai',
                    'files',
                    'presentations',
                    'portal',
                    'site-monitor',
                    'recruiting',
                ]);
                expect(subagents.map((s) => s.name)).not.toContain('sheets_qa');
            });

            it('builds the capabilities for the run context without a checkpointer', () => {
                create().build(client, ctx);

                expect(catalog.buildAgent).toHaveBeenCalledWith(ctx);
                expect(tasks.buildAgent).toHaveBeenCalledWith(ctx);
                expect(meetings.buildAgent).toHaveBeenCalledWith(ctx);
                expect(vocalAi.buildAgent).toHaveBeenCalledWith(ctx);
                expect(files.buildAgent).toHaveBeenCalledWith(ctx);
                expect(presentations.buildAgent).toHaveBeenCalledWith(ctx);
                expect(portal.buildAgent).toHaveBeenCalledWith(ctx);
                expect(siteMonitor.buildAgent).toHaveBeenCalledWith(ctx);
                expect(recruiting.buildAgent).toHaveBeenCalledWith(ctx);
            });
        },
    );

    describe('spec widgets flag', () => {
        function promptOf(): string {
            return (createDeepAgent.mock.calls[0][0] as DeepAgentOptions).systemPrompt;
        }

        it('adds the spec instruction to the orchestrator when the flag is on', () => {
            create(new ClientProfileRegistry(), true).build('manager-app', ctx);

            expect(promptOf()).toContain(SPEC_WIDGETS_PROMPT);
            expect(promptOf()).toContain('ProgramList');
            expect(promptOf()).toContain('поля по колонкам');
        });

        it('keeps the orchestrator prompt unchanged when the flag is off', () => {
            create(new ClientProfileRegistry(), false).build('manager-app', ctx);

            expect(promptOf()).toBe(
                buildOrchestratorPrompt([
                    catalog,
                    tasks,
                    meetings,
                    vocalAi,
                    files,
                    presentations,
                    portal,
                    siteMonitor,
                    recruiting,
                ]),
            );
        });

        it('does not touch the telegram profile even when the flag is on', () => {
            create(new ClientProfileRegistry(), true).build('telegram', ctx);

            expect(createDeepAgent).not.toHaveBeenCalled();
            expect(tasks.buildAgent).toHaveBeenCalledWith(ctx, { checkpointer });
            expect(siteMonitor.buildAgent).not.toHaveBeenCalled();
            expect(recruiting.buildAgent).not.toHaveBeenCalled();
        });
    });

    describe('client telegram (profile telegram)', () => {
        it('returns the tasks capability agent built with the checkpointer', () => {
            const agent = create().build('telegram', ctx);

            expect(agent).toBe(tasks.built);
            expect(tasks.buildAgent).toHaveBeenCalledWith(ctx, { checkpointer });
        });

        it('has no subagents, no price and no meeting tools', () => {
            create().build('telegram', ctx);

            expect(tasks.buildAgent).toHaveBeenCalledWith(ctx, { checkpointer });

            expect(createDeepAgent).not.toHaveBeenCalled();
            expect(catalog.buildAgent).not.toHaveBeenCalled();
            expect(meetings.buildAgent).not.toHaveBeenCalled();
            expect(vocalAi.buildAgent).not.toHaveBeenCalled();
            expect(files.buildAgent).not.toHaveBeenCalled();
            expect(presentations.buildAgent).not.toHaveBeenCalled();
            expect(portal.buildAgent).not.toHaveBeenCalled();
        });
    });

    it('gives the org structure tools to the app profile only', () => {
        create().build('telegram', ctx);

        expect(createDeepAgent).not.toHaveBeenCalled();
    });

    it('uses the same tasks capability in both profiles', () => {
        const factory = create();
        factory.build('manager-app', ctx);
        factory.build('telegram', ctx);

        expect(tasks.buildAgent).toHaveBeenCalledTimes(2);
    });

    it('rejects an unknown client before building anything', () => {
        expect(() => create().build('unknown' as ClientId, ctx)).toThrow(UnknownClientError);
        expect(createDeepAgent).not.toHaveBeenCalled();
        expect(catalog.buildAgent).not.toHaveBeenCalled();
        expect(tasks.buildAgent).not.toHaveBeenCalled();
        expect(meetings.buildAgent).not.toHaveBeenCalled();
        expect(vocalAi.buildAgent).not.toHaveBeenCalled();
        expect(files.buildAgent).not.toHaveBeenCalled();
        expect(portal.buildAgent).not.toHaveBeenCalled();
    });

    it('follows the registry when a client gets its own profile', () => {
        const registry = new ClientProfileRegistry({ 'employee-app': 'telegram' });
        const agent = create(registry).build('employee-app', ctx);

        expect(agent).toBe(tasks.built);
    });
});
