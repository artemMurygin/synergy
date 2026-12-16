/** Настройки персонального отчёта руководителю отдела (общие поля — из отчёта качества). */
export abstract class PersonalReportSettingsPort {
    abstract readonly projectId: string;
    abstract readonly mainMetricGroupId: string;
    abstract readonly targetPercent: number;
    abstract readonly stableDeltaPercent: number;
    abstract readonly reservationMs: number;
    abstract readonly attempts: number;
    abstract readonly backoffMs: number;
    abstract readonly cron: string;
    abstract readonly isBotConfigured: boolean;
    abstract readonly maxMistakes: number;
    abstract readonly maxReasonsPerMistake: number;
    abstract readonly reasonMaxChars: number;
    abstract readonly mistakeTextMaxChars: number;
    abstract readonly messageMaxChars: number;
    abstract readonly llm: {
        readonly model: string;
        readonly timeoutMs: number;
        readonly concurrency: number;
        readonly enabled: boolean;
    };
    /** `head_user_id` отделов, для которых формируется отчёт. */
    abstract readonly recipientUserIds: ReadonlySet<string>;
    /** Тестовый чат `send-test`. */
    abstract readonly testChatId: bigint;
}
