import { defineModuleConfig } from '../../shared/config/define-module-config';

/** Ежедневный отчёт качества звонков в Telegram. */
export interface QualityReportConfig {
    /** Cron (Europe/Moscow) формирования отчёта. */
    readonly cron: string;
    readonly projectId: string;
    /** Группа критериев VocalAI, по которой считается оценка («Основные критерии» проекта): процент звонка = scoreSum / scoreSumMax группы. */
    readonly mainMetricGroupId: string;
    /** Целевой показатель качества, % (строка «Целевой показатель» в шапке сообщения). */
    readonly targetPercent: number;
    /** Изменение оценки (в процентных пунктах) не больше этого модуля считается «без изменений». */
    readonly stableDeltaPercent: number;
    readonly reservationMs: number;
    readonly attempts: number;
    readonly backoffMs: number;
}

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
    readonly qualityReport: QualityReportConfig;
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
    qualityReport: {
        cron: '0 9 * * *',
        projectId: '515',
        mainMetricGroupId: '2462',
        targetPercent: 90,
        stableDeltaPercent: 0.5,
        reservationMs: 120_000,
        attempts: 5,
        backoffMs: 60_000,
    },
};

/** Профиль выбирается по `APP_ENV` (`configProfile`): дев-стенды — `development`, прод — `production`. */
interface VocalAiProfileConfig {
    /** Группа Telegram ежедневного отчёта качества (ID строкой, `-100…`); `null`: не настроена, отчёт сохраняется как `skipped`. */
    readonly qualityReportChatId: string | null;
}

const development: VocalAiProfileConfig = { qualityReportChatId: null };
const production: VocalAiProfileConfig = { qualityReportChatId: '-1003289675141' };

/** URL, логин и пароль VocalAI (`VOCAL_AI_BASE_URL`, `VOCAL_AI_SYNERGY_*`) остаются в env. */
export const VOCAL_AI_CONFIG = defineModuleConfig({ base, development, production });
