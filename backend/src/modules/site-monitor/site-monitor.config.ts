import { defineModuleConfig } from '../../shared/config/define-module-config';

/**
 * Настройки модуля site-monitor. Секреты остаются в env
 * (`SITE_MONITOR_INGEST_TOKEN`, `SITE_MONITOR_SHOT_URL_SECRET`).
 * Профильных различий нет.
 */
export const SITE_MONITOR_CONFIG = defineModuleConfig({
    base: {
        maxBodyMb: 16,
        maxShotMb: 5,
        draftTtlHours: 24,
        shotRetentionDays: 90,
        shotLinkTtlSec: 3600,
        deliveryReservationMs: 120_000,
        defaultPageSize: 20,
        maxPageSize: 100,
        defaultRunsLimit: 30,
        maxPeriodDays: 92,
        purgeCron: '30 3 * * *',
        agentResponseMaxChars: 12000,
        analytics: {
            queryMaxRows: 200,
            queryTimeoutMs: 5000,
            queryWorkMemMb: 32,
            queryPoolSize: 2,
            queryCellMaxChars: 300,
        },
        telegramChatId: -5539981317n,
    },
    development: {},
    production: {},
});
