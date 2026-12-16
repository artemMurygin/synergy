import type { ConfigService } from '@nestjs/config';
import { configProfile } from '../../../../shared/config/config-profile';
import type { Env } from '../../../../shared/config/env.schema';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { PersonalReportSettingsPort } from '../../application/personal-report/personal-report-settings.port';
import {
    VOCAL_AI_CONFIG,
    type PersonalReportConfig,
    type QualityReportConfig,
} from '../../vocal-ai.config';

export interface PersonalReportSettingsValues {
    readonly qualityReport: QualityReportConfig;
    readonly personalReport: PersonalReportConfig;
    readonly recipientUserIds: readonly string[];
    /** ID тестового чата строкой. */
    readonly testChatId: string;
}

const CHAT_ID_PATTERN = /^-?\d+$/;

function parseChatId(raw: string): bigint {
    if (!CHAT_ID_PATTERN.test(raw)) {
        throw new ArgumentInvalidError('personalReport.testChatId must be an integer string');
    }
    return BigInt(raw);
}

/** Настройки персонального отчёта: значения конфига профиля; бот настроен при наличии `TELEGRAM_BOT_TOKEN`. */
export class PersonalReportSettings extends PersonalReportSettingsPort {
    readonly projectId: string;
    readonly mainMetricGroupId: string;
    readonly targetPercent: number;
    readonly stableDeltaPercent: number;
    readonly reservationMs: number;
    readonly attempts: number;
    readonly backoffMs: number;
    readonly cron: string;
    readonly isBotConfigured: boolean;
    readonly maxMistakes: number;
    readonly maxReasonsPerMistake: number;
    readonly reasonMaxChars: number;
    readonly mistakeTextMaxChars: number;
    readonly messageMaxChars: number;
    readonly llm: PersonalReportConfig['llm'];
    readonly recipientUserIds: ReadonlySet<string>;
    readonly testChatId: bigint;

    constructor(values: PersonalReportSettingsValues, isBotConfigured: boolean) {
        super();
        const { qualityReport, personalReport } = values;
        this.projectId = qualityReport.projectId;
        this.mainMetricGroupId = qualityReport.mainMetricGroupId;
        this.targetPercent = qualityReport.targetPercent;
        this.stableDeltaPercent = qualityReport.stableDeltaPercent;
        this.reservationMs = qualityReport.reservationMs;
        this.attempts = qualityReport.attempts;
        this.backoffMs = qualityReport.backoffMs;
        this.cron = personalReport.cron;
        this.isBotConfigured = isBotConfigured;
        this.maxMistakes = personalReport.maxMistakes;
        this.maxReasonsPerMistake = personalReport.maxReasonsPerMistake;
        this.reasonMaxChars = personalReport.reasonMaxChars;
        this.mistakeTextMaxChars = personalReport.mistakeTextMaxChars;
        this.messageMaxChars = personalReport.messageMaxChars;
        this.llm = personalReport.llm;
        this.recipientUserIds = new Set(values.recipientUserIds);
        this.testChatId = parseChatId(values.testChatId);
    }

    static fromConfig(config: ConfigService<Env, true>): PersonalReportSettings {
        const profile = VOCAL_AI_CONFIG.forProfile(configProfile(config));
        const token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
        return new PersonalReportSettings(
            {
                qualityReport: profile.qualityReport,
                personalReport: profile.personalReport,
                recipientUserIds: profile.personalReportRecipientUserIds,
                testChatId: profile.personalReportTestChatId,
            },
            token !== undefined && token !== '',
        );
    }
}
