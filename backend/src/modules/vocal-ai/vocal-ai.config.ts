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

/** Персональный отчёт руководителю отдела: качество звонков сотрудников за вчера. */
export interface PersonalReportConfig {
    /** Cron (Europe/Moscow) формирования отчёта. */
    readonly cron: string;
    /** Сколько ошибок показывать у сотрудника. */
    readonly maxMistakes: number;
    /** Сколько пояснений VocalAI отдавать модели на одну ошибку и их длина. */
    readonly maxReasonsPerMistake: number;
    readonly reasonMaxChars: number;
    /** Максимальная длина формулировки ошибки от модели. */
    readonly mistakeTextMaxChars: number;
    /** Максимальная длина одной части сообщения Telegram. */
    readonly messageMaxChars: number;
    readonly llm: {
        readonly model: string;
        readonly timeoutMs: number;
        readonly concurrency: number;
        /** false: формулировки не запрашиваются, ошибки выводятся названиями критериев. */
        readonly enabled: boolean;
    };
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
    readonly personalReport: PersonalReportConfig;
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
    personalReport: {
        cron: '0 9 * * *',
        maxMistakes: 3,
        maxReasonsPerMistake: 5,
        reasonMaxChars: 400,
        mistakeTextMaxChars: 120,
        messageMaxChars: 3900,
        llm: {
            model: 'anthropic/claude-sonnet-4.5',
            timeoutMs: 30_000,
            concurrency: 4,
            enabled: true,
        },
    },
};

/** Профиль выбирается по `APP_ENV` (`configProfile`): дев-стенды — `development`, прод — `production`. */
interface VocalAiProfileConfig {
    /** Группа Telegram ежедневного отчёта качества (ID строкой, `-100…`); `null`: не настроена, отчёт сохраняется как `skipped`. */
    readonly qualityReportChatId: string | null;
    /** ID пользователей-руководителей отделов (`head_user_id`), которым уходит персональный отчёт; пусто: отчёт никому не формируется. */
    readonly personalReportRecipientUserIds: readonly string[];
    /** Тестовый чат для `send-test` персонального отчёта (ID строкой). */
    readonly personalReportTestChatId: string;
}

const development: VocalAiProfileConfig = {
    qualityReportChatId: null,
    personalReportRecipientUserIds: [],
    personalReportTestChatId: '-5435298211',
};
const production: VocalAiProfileConfig = {
    qualityReportChatId: '-1003289675141',
    // TODO: подставить id пилотного РОПа, когда пользователь его сообщит; пока отчёт никому не уйдёт
    personalReportRecipientUserIds: ['<id пилотного РОПа>'],
    personalReportTestChatId: '-5435298211',
};

/** URL, логин и пароль VocalAI (`VOCAL_AI_BASE_URL`, `VOCAL_AI_SYNERGY_*`) остаются в env. */
export const VOCAL_AI_CONFIG = defineModuleConfig({ base, development, production });
