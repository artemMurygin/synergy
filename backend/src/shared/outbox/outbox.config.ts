import { defineModuleConfig } from '../config/define-module-config';

/** Параметры опроса и обработки outbox. */
export const OUTBOX_CONFIG = defineModuleConfig({
    base: { pollIntervalMs: 1000, batchSize: 50, maxAttempts: 10, retentionDays: 7 },
    development: {},
    production: {},
});
