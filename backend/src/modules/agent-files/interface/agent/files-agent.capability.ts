import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { createAgent } from 'langchain';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import type { PinoLogger } from 'nestjs-pino';
import { createFileTools, type FileToolsDeps } from './file-tools';
import { FILES_AGENT_DESCRIPTION, buildFilesAgentPrompt } from './files-agent-prompt';

/**
 * Capability `files`: специалист по файлам (изображения, xlsx, docx) с историей чата (fork).
 * Флаги промпта берутся из состава инструментов: `deps.script` и `deps.office` (null — недоступны).
 */
export class FilesAgentCapability implements AgentCapability {
    readonly name = 'files';

    readonly description = FILES_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: FileToolsDeps,
        private readonly model: BaseChatModel,
        private readonly logger?: PinoLogger,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        return createAgent({
            model: this.model,
            tools: Object.values(createFileTools(this.deps, ctx, this.logger)),
            systemPrompt: buildFilesAgentPrompt({
                visionEnabled: this.deps.viewImage !== null,
                sandboxEnabled: (this.deps.script ?? null) !== null,
                officeEnabled: (this.deps.office ?? null) !== null,
            }),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
