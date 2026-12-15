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
import { createReadOnlySkillsMiddleware } from '../../../../shared/agent-skills';
import { DocumentSkills } from './document-skills';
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
        /** Корень скиллов (`<источник>/<имя>/SKILL.md`); агент только читает его. */
        private readonly skillsDir: string = DocumentSkills.ROOT_DIR,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        const scriptEnabled = this.deps.script != null;
        return createAgent({
            model: this.model,
            tools: Object.values(createPresentationTools(this.deps, ctx, this.logger)),
            middleware: createReadOnlySkillsMiddleware({
                rootDir: this.skillsDir,
                sources: DocumentSkills.sourcesFor('presentations', scriptEnabled),
            }),
            systemPrompt: buildPresentationsAgentPrompt({ scriptEnabled }),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
