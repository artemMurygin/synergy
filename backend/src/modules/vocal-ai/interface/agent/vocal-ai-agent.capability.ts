import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent } from 'langchain';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import { VOCAL_AI_AGENT_DESCRIPTION, VOCAL_AI_AGENT_SYSTEM_PROMPT } from './vocal-ai-agent-prompt';
import { createVocalAiTools, type VocalAiToolsDeps } from './vocal-ai-tools';

export { VOCAL_AI_AGENT_SYSTEM_PROMPT };

/** Capability "vocal-ai": search звонки, их детали, статистика и ссылки на звонки для пользователя. */
export class VocalAiAgentCapability implements AgentCapability {
    readonly name = 'vocal-ai';

    readonly description = VOCAL_AI_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: VocalAiToolsDeps,
        private readonly model: BaseChatModel,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        const tools = Object.values(createVocalAiTools(this.deps, ctx));
        return createAgent({
            model: this.model,
            tools,
            systemPrompt: VOCAL_AI_AGENT_SYSTEM_PROMPT,
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
