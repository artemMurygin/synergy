import { defineModuleConfig } from '../../shared/config/define-module-config';
import type { ChatModelSetting } from '../../shared/llm';

/** How the chat model of the orchestrator is reached. */
export type OrchestratorModelSetting = ChatModelSetting;

/** Настройки модуля assistant; профильное различие — только `specWidgets`. */
export const ASSISTANT_CONFIG = defineModuleConfig({
    base: {
        /** The orchestrator only routes between capabilities, so a small fast model is enough. */
        model: {
            name: 'anthropic/claude-haiku-5.5',
            provider: 'openrouter',
            reasoningEffort: 'low',
            promptCache: true,
        } satisfies OrchestratorModelSetting,
        /** Step limit (LangGraph recursion limit) of one run, nested subagents included. */
        maxSteps: 60,
        /** Time limit for one run, ms. */
        timeoutMs: 180_000,
        /** Пауза между попытками доставить системное сообщение в занятый чат, мс. */
        systemMessageRetryMs: 5_000,
        /** Срок жизни системного сообщения от постановки, мс; потом оно отбрасывается. */
        systemMessageDeadlineMs: 600_000,
    },
    development: { specWidgets: false },
    production: { specWidgets: false },
});
