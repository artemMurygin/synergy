import type { ChatModelSetting } from '../../shared/llm';

export const PORTAL_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: {
        name: 'anthropic/claude-haiku-5.5',
        provider: 'openrouter',
        reasoningEffort: 'low',
        promptCache: true,
    },
};
