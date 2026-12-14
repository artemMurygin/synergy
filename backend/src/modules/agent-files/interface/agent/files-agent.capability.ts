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
import {
    FILES_AGENT_DESCRIPTION,
    buildFilesAgentPrompt,
    type PromptTemplate,
} from './files-agent-prompt';
import { createGoogleFileTools, type GoogleFileToolsDeps } from './google-file-tools';

/** Подключение Google к специалисту: передаётся только при `GoogleSettings.enabled`. */
export interface FilesAgentGoogle {
    readonly deps: GoogleFileToolsDeps;
    readonly templates: readonly PromptTemplate[];
}

/** Capability `files`: специалист по файлам (изображения, xlsx, docx, Google-файлы) с историей чата (fork). */
export class FilesAgentCapability implements AgentCapability {
    readonly name = 'files';

    readonly description = FILES_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'fork';

    constructor(
        private readonly deps: FileToolsDeps,
        private readonly model: BaseChatModel,
        private readonly logger?: PinoLogger,
        private readonly google: FilesAgentGoogle | null = null,
    ) {}

    buildAgent(ctx: AgentRunContext, options?: BuildAgentOptions): CapabilityAgent {
        return createAgent({
            model: this.model,
            tools: [
                ...Object.values(createFileTools(this.deps, ctx, this.logger)),
                ...(this.google === null
                    ? []
                    : Object.values(createGoogleFileTools(this.google.deps, ctx, this.logger))),
            ],
            systemPrompt: buildFilesAgentPrompt({
                visionEnabled: this.deps.viewImage !== null,
                googleEnabled: this.google !== null,
                templates: this.google?.templates ?? [],
            }),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
