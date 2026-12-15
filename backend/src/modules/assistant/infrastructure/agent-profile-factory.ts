import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage } from '@langchain/core/messages';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { createDeepAgent, type CompiledSubAgent } from 'deepagents';
import type {
    AgentCapability,
    AgentRunContext,
    CapabilityAgent,
} from '../../../shared/agent-capability';
import type { ClientProfileRegistry } from '../application/client-profile-registry';
import type { ClientId } from '../../../shared/client/client-id';
import type { AgentContextWriterPort } from '../domain/ports/agent-context-writer.port';
import type { OrgStructurePort } from '../domain/ports/org-structure.port';
import {
    createOrgStructureTools,
    type OrgStructureErrorLogger,
} from '../interface/agent/org-structure-tools';
import { buildOrchestratorPrompt } from './orchestrator-prompt';

export interface AgentProfileFactoryOptions {
    readonly registry: ClientProfileRegistry;
    readonly catalog: AgentCapability;
    readonly tasks: AgentCapability;
    readonly meetings: AgentCapability;
    readonly vocalAi: AgentCapability;
    /** Files specialist: images, xlsx and docx in a run workspace; the app profile only. */
    readonly files: AgentCapability;
    /** Presentations specialist: building, reading and editing pptx in the run workspace; the app profile only. */
    readonly presentations: AgentCapability;
    /** Portal specialist: what agents can do, skill requests, catalog changes; the app profile only. */
    readonly portal: AgentCapability;
    /** Site monitor specialist: changes on synergy.ru by published reports; the app profile only. */
    readonly siteMonitor: AgentCapability;
    /** Resume screening specialist: hh.ru search, evaluation and a Google Sheet; the app profile only. */
    readonly recruiting: AgentCapability;
    /** Org structure read for the orchestrator tools; the app profile only. */
    readonly orgStructure: OrgStructurePort;
    readonly logger: OrgStructureErrorLogger;
    readonly orchestratorModel: BaseChatModel;
    /** Stores the chat history of the top-level agent of every profile. */
    readonly checkpointer: BaseCheckpointSaver;
    /** Teaches the orchestrator to answer with spec widget blocks; the app profile only. */
    readonly specWidgets?: boolean;
}

interface ThreadStateWriter {
    updateState(
        config: { configurable: Record<string, string> },
        values: { messages: AIMessage[] },
    ): Promise<unknown>;
}

function createContextWriter(
    model: BaseChatModel,
    checkpointer: BaseCheckpointSaver,
): ThreadStateWriter {
    return createDeepAgent({ model, checkpointer, subagents: [] }).graph;
}

export class AgentProfileFactory implements AgentContextWriterPort {
    private writer: ThreadStateWriter | undefined;

    constructor(private readonly options: AgentProfileFactoryOptions) {}

    // The writer has no specialists: only its state schema and checkpointer matter here.
    async appendAssistantMessage(threadId: string, text: string): Promise<void> {
        await this.contextWriter().updateState(
            { configurable: { thread_id: threadId } },
            { messages: [new AIMessage(text)] },
        );
    }

    private contextWriter(): ThreadStateWriter {
        this.writer ??= createContextWriter(
            this.options.orchestratorModel,
            this.options.checkpointer,
        );
        return this.writer;
    }

    build(client: ClientId, ctx: AgentRunContext): CapabilityAgent {
        // The registry rejects an unknown client before any capability is built.
        switch (this.options.registry.profileOf(client)) {
            case 'app':
                return this.buildApp(ctx);
            case 'telegram':
                return this.buildTelegram(ctx);
        }
    }

    /** Orchestrator deep agent that delegates to the catalog, task, meeting, vocal-ai, files, presentations, site monitor and recruiting specialists. */
    private buildApp(ctx: AgentRunContext): CapabilityAgent {
        const {
            catalog,
            tasks,
            meetings,
            vocalAi,
            files,
            presentations,
            portal,
            siteMonitor,
            recruiting,
            orgStructure,
            logger,
            orchestratorModel,
            checkpointer,
            specWidgets,
        } = this.options;
        const capabilities = [
            catalog,
            tasks,
            meetings,
            vocalAi,
            files,
            presentations,
            portal,
            siteMonitor,
            recruiting,
        ];
        const subagents = capabilities.map((capability): CompiledSubAgent => ({
            name: capability.name,
            description: capability.description,
            runnable: capability.buildAgent(ctx),
            mode: capability.mode,
        }));
        return createDeepAgent({
            model: orchestratorModel,
            checkpointer,
            systemPrompt: buildOrchestratorPrompt(capabilities, { specWidgets }),
            tools: Object.values(createOrgStructureTools(orgStructure, ctx, logger)),
            subagents,
        });
    }

    /** The tasks agent alone, with its own dialog history: no subagents, no price tools. */
    private buildTelegram(ctx: AgentRunContext): CapabilityAgent {
        const { tasks, checkpointer } = this.options;
        return tasks.buildAgent(ctx, { checkpointer });
    }
}
