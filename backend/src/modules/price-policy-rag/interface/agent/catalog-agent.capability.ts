import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda, type RunnableConfig } from '@langchain/core/runnables';
import { GraphRecursionError } from '@langchain/langgraph';
import { createAgent } from 'langchain';
import type {
    AgentCapability,
    AgentCapabilityMode,
    AgentRunContext,
    BuildAgentOptions,
    CapabilityAgent,
} from '../../../../shared/agent-capability';
import { CATALOG_AGENT_CONFIG } from '../../price-policy-rag.config';
import { CATALOG_AGENT_DESCRIPTION, CATALOG_AGENT_SYSTEM_PROMPT } from './catalog-agent-prompt';
import { createCatalogTools, type CatalogToolsDeps } from './catalog-tools';

export const CATALOG_AGENT_TIMEOUT_TEXT =
    'Не успел найти ответ за отведённое время, уточните запрос';

export const CATALOG_AGENT_STEP_LIMIT_TEXT =
    'Не удалось найти ответ за разумное число шагов, уточните запрос';

export interface CatalogAgentOptions {
    readonly maxSteps?: number;
    readonly timeoutMs?: number;
}

/** Capability `catalog`: поиск и детали программ и курсов; изолированный агент без истории чата. */
export class CatalogAgentCapability implements AgentCapability {
    readonly name = 'catalog';

    readonly description = CATALOG_AGENT_DESCRIPTION;

    readonly mode: AgentCapabilityMode = 'isolated';

    constructor(
        private readonly deps: CatalogToolsDeps,
        private readonly model: BaseChatModel,
        private readonly options: CatalogAgentOptions = {},
    ) {}

    createTools(ctx: AgentRunContext): ReturnType<typeof createCatalogTools> {
        return createCatalogTools(this.deps, ctx);
    }

    // Контекст и checkpointer не нужны: агент без состояния, поручение приходит одним текстом.
    buildAgent(ctx: AgentRunContext, _options?: BuildAgentOptions): CapabilityAgent {
        const agent = createAgent({
            model: this.model,
            tools: Object.values(this.createTools(ctx)),
            systemPrompt: CATALOG_AGENT_SYSTEM_PROMPT,
        });
        const recursionLimit = this.options.maxSteps ?? CATALOG_AGENT_CONFIG.maxSteps;
        const timeoutMs = this.options.timeoutMs ?? CATALOG_AGENT_CONFIG.timeoutMs;

        return RunnableLambda.from(async (input: unknown, config?: RunnableConfig) => {
            const controller = new AbortController();
            const parentSignal = config?.signal;
            const onParentAbort = (): void => {
                controller.abort();
            };
            parentSignal?.addEventListener('abort', onParentAbort, { once: true });
            let timer: NodeJS.Timeout | undefined;
            const timedOut = new Promise<'timeout'>((resolve) => {
                timer = setTimeout(() => {
                    controller.abort();
                    resolve('timeout');
                }, timeoutMs);
            });
            const run = agent
                .invoke(input as never, { ...config, recursionLimit, signal: controller.signal })
                .catch((error: unknown) => {
                    if (controller.signal.aborted && parentSignal?.aborted !== true) {
                        return 'timeout' as const;
                    }
                    if (error instanceof GraphRecursionError) return 'step_limit' as const;
                    throw error;
                });
            try {
                const result = await Promise.race([run, timedOut]);
                if (result === 'timeout') {
                    return { messages: [new AIMessage(CATALOG_AGENT_TIMEOUT_TEXT)] };
                }
                if (result === 'step_limit') {
                    return { messages: [new AIMessage(CATALOG_AGENT_STEP_LIMIT_TEXT)] };
                }
                return result;
            } finally {
                clearTimeout(timer);
                parentSignal?.removeEventListener('abort', onParentAbort);
            }
        });
    }
}
