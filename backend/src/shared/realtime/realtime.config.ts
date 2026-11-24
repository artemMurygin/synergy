import { defineModuleConfig } from '../config/define-module-config';

/** Пинг WebSocket; Redis и `AUTH_ALLOWED_ORIGINS` остаются в env. Инвариант: ≤ 25 000 мс (design D4). */
export const REALTIME_CONFIG = defineModuleConfig({
    base: { wsPingIntervalMs: 20_000 },
    development: {},
    production: {},
});
