import { defineModuleConfig } from '../../shared/config/define-module-config';

export interface VocalAiBaseConfig {
    /** ID проектов VocalAI для синхронизации; пустой список: планировщик не регистрирует ни одного job. */
    readonly projectIds: readonly string[];
    readonly syncIntervalMinutes: number;
    readonly syncAttempts: number;
    readonly syncBackoffMs: number;
    /** Дата (ISO), с которой начинается первичный backfill нового проекта; `null`: с эпохи. */
    readonly backfillFromDate: string | null;
    /** Очередь детализации звонков: лимит запросов к VocalAI в секунду, повторы и размер пачки sweep. */
    readonly detailRatePerSecond: number;
    readonly detailAttempts: number;
    readonly detailBackoffMs: number;
    readonly detailSweepBatch: number;
    /** Cron (Europe/Moscow) полной синхронизации справочников VocalAI. */
    readonly referenceSyncCron: string;
    /** Тулы аналитики речи: statement_timeout запросов (мс) и бюджет размера ответа тула (символы). */
    readonly analyticsStatementTimeoutMs: number;
    readonly toolResponseMaxChars: number;
}

const base: VocalAiBaseConfig = {
    projectIds: ['663', '252', '292', '363', '474', '515', '558', '571'],
    syncIntervalMinutes: 5,
    syncAttempts: 3,
    syncBackoffMs: 5000,
    backfillFromDate: '2026-10-30',
    detailRatePerSecond: 2,
    detailAttempts: 5,
    detailBackoffMs: 5000,
    detailSweepBatch: 500,
    referenceSyncCron: '0 3 * * *',
    analyticsStatementTimeoutMs: 5000,
    toolResponseMaxChars: 12000,
};

/** URL, логин и пароль VocalAI (`VOCAL_AI_BASE_URL`, `VOCAL_AI_SYNERGY_*`) остаются в env. Профильных различий нет. */
export const VOCAL_AI_CONFIG = defineModuleConfig({
    base,
    development: {},
    production: {},
});
