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
    abstract readonly telegramChatId: bigint | null;
}
