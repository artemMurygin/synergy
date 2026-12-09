/** Настройки ежедневного отчёта качества (проект, чат, пороги, срок резерва). */
export abstract class QualityReportSettingsPort {
    abstract readonly projectId: string;
    abstract readonly mainMetricGroupId: string;
    /** null — чат не настроен. */
    abstract readonly chatId: bigint | null;
    abstract readonly isBotConfigured: boolean;
    abstract readonly targetPercent: number;
    abstract readonly stableDeltaPercent: number;
    abstract readonly reservationMs: number;
}
