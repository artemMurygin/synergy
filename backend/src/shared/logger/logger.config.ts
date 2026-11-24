import { defineModuleConfig } from '../config/define-module-config';

/** Уровень логов по профилю и метка приложения в Loki; `LOKI_URL` остаётся в env. */
export const LOGGER_CONFIG = defineModuleConfig({
    base: { lokiLabelsApp: 'audit-agent' },
    development: { level: 'debug' },
    production: { level: 'info' },
});
