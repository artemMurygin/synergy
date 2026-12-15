import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import type { FileToolsDeps } from './file-tools';
import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from './presentations-agent-prompt';
import { createPresentationTools } from './presentation-tools';

/** Capability `presentations`: специалист по презентациям (сборка и правка pptx, проверка, публикация) с историей чата (fork). */
export class PresentationsAgentCapability implements AgentCapability {
    readonly name = 'presentations';

    readonly description = PRESENTATIONS_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: FileToolsDeps,
        private readonly model: BaseChatModel,
        private readonly logger?: PinoLogger,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        return createAgent({
            model: this.model,
            tools: Object.values(createPresentationTools(this.deps, ctx, this.logger)),
            systemPrompt: buildPresentationsAgentPrompt(),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
