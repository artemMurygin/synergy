/** Ограничения аналитического запроса агента (`site_monitor_query`). */
export interface SiteMonitorAnalyticsSettings {
    readonly queryMaxRows: number;
    readonly queryTimeoutMs: number;
    readonly queryWorkMemMb: number;
    readonly queryPoolSize: number;
    readonly queryCellMaxChars: number;
}

/** Настройки модуля, выбранные по профилю в DI-фабрике (`SITE_MONITOR_CONFIG.forProfile`). */
export abstract class SiteMonitorSettings {
    abstract readonly maxShotMb: number;
    abstract readonly draftTtlHours: number;
    abstract readonly shotRetentionDays: number;
    abstract readonly shotLinkTtlSec: number;
    abstract readonly deliveryReservationMs: number;
    abstract readonly defaultPageSize: number;
    abstract readonly maxPageSize: number;
    abstract readonly defaultRunsLimit: number;
    abstract readonly maxPeriodDays: number;
    abstract readonly purgeCron: string;
    abstract readonly agentResponseMaxChars: number;
    abstract readonly analytics: SiteMonitorAnalyticsSettings;
    abstract readonly telegramChatId: bigint | null;
}
