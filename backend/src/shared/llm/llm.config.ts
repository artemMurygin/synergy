import { defineModuleConfig } from '../config/define-module-config';

/** Таймаут и ретраи вызовов LLM; ключи и базовые URL остаются в env. */
export const LLM_CONFIG = defineModuleConfig({
    base: { timeoutMs: 60_000, maxRetries: 1 },
    development: {},
    production: {},
});
