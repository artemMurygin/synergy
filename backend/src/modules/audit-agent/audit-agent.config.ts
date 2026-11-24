import { defineModuleConfig } from '../../shared/config/define-module-config';
import type { ChatModelSetting } from '../../shared/llm';

/** Настройки модуля audit-agent. Профильных различий нет. */
export const AUDIT_AGENT_CONFIG = defineModuleConfig({
    base: {
        model: { name: 'gpt-4o-mini', provider: 'omniroute' } satisfies ChatModelSetting,
        dealSync: {
            intervalMinutes: 60,
            defaultWindowMinutes: 60,
            attempts: 3,
            backoffMs: 5000,
        },
        audit: { attempts: 3, backoffMs: 10000 },
        notification: { attempts: 5, backoffMs: 5000 },
    },
    development: {},
    production: {},
});
