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
import { createReadOnlySkillsMiddleware } from '../../../../shared/agent-skills';
import { DocumentSkills } from './document-skills';
import { createFileTools, type FileToolsDeps } from './file-tools';
import { FILES_AGENT_DESCRIPTION, buildFilesAgentPrompt } from './files-agent-prompt';

/** Capability `files`: специалист по файлам (изображения, создание xlsx и docx скриптом, правка docx, проверка и публикация) с историей чата (fork). */
export class FilesAgentCapability implements AgentCapability {
    readonly name = 'files';

    readonly description = FILES_AGENT_DESCRIPTION;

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
            tools: Object.values(createFileTools(this.deps, ctx, this.logger)),
            middleware: createReadOnlySkillsMiddleware({
                rootDir: this.skillsDir,
                sources: DocumentSkills.sourcesFor('files', scriptEnabled),
            }),
            systemPrompt: buildFilesAgentPrompt({
                visionEnabled: this.deps.viewImage !== null,
                scriptEnabled,
            }),
            ...(options?.checkpointer === undefined ? {} : { checkpointer: options.checkpointer }),
        });
    }
}
