import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent } from 'langchain';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import {
    RECRUITING_AGENT_DESCRIPTION,
    buildRecruitingAgentPrompt,
} from './recruiting-agent-prompt';
import { createRecruitingTools, type RecruitingToolsDeps } from './recruiting-tools';

/** Capability `recruiting`: подбор резюме hh.ru; видит историю чата (fork), в том числе вложения. */
export class RecruitingAgentCapability implements AgentCapability {
    readonly name = 'recruiting';

    readonly description = RECRUITING_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: RecruitingToolsDeps,
        private readonly model: BaseChatModel,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        return createAgent({
            model: this.model,
            tools: Object.values(createRecruitingTools(this.deps, ctx)),
            systemPrompt: buildRecruitingAgentPrompt(),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
