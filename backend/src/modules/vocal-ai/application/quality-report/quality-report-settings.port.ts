/** Настройки ежедневного отчёта качества (проект, чат, пороги, срок резерва). */
export abstract class QualityReportSettingsPort {
    abstract readonly projectId: string;
    /** null — чат не настроен. */
    abstract readonly chatId: bigint | null;
    abstract readonly isBotConfigured: boolean;
    abstract readonly belowThresholdPercent: number;
    abstract readonly stableDeltaPercent: number;
    abstract readonly reservationMs: number;
}
