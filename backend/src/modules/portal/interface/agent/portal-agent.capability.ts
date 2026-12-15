import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent } from 'langchain';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import { createReadOnlySkillsMiddleware } from '../../../../shared/agent-skills';
import { buildPortalAgentPrompt } from './portal-agent-prompt';
import { PORTAL_AGENT_SKILL_SOURCES } from './portal-agent-skills';
import { createPortalTools, type PortalToolsDeps } from './portal-tools';

export class PortalAgentCapability implements AgentCapability {
    readonly name = 'portal';

    readonly description =
        'Портал навыков: что умеют агенты ассистента, каталог продуктов, агентов и навыков, подача заявки на новый навык и статус заявок, изменения каталога (продукты, агенты, навыки, статусы навыков, инструкции). Выбирай для вопросов «что ты умеешь», «что умеют агенты», о заявках на навыки и об изменении каталога.';

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: PortalToolsDeps,
        private readonly model: BaseChatModel,
        private readonly skillsDir: string,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        const tools = Object.values(createPortalTools(this.deps, ctx));
        return createAgent({
            model: this.model,
            tools,
            systemPrompt: buildPortalAgentPrompt(),
            middleware: createReadOnlySkillsMiddleware({
                rootDir: this.skillsDir,
                sources: PORTAL_AGENT_SKILL_SOURCES,
            }),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
