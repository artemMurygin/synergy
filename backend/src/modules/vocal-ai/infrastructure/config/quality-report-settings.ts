import type { ConfigService } from '@nestjs/config';
import { configProfile } from '../../../../shared/config/config-profile';
import type { Env } from '../../../../shared/config/env.schema';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { QualityReportSettingsPort } from '../../application/quality-report/quality-report-settings.port';
import { VOCAL_AI_CONFIG, type QualityReportConfig } from '../../vocal-ai.config';

export type QualityReportSettingsValues = QualityReportConfig & {
    /** ID группы Telegram строкой; `null` — не настроена. */
    readonly chatId: string | null;
};

const CHAT_ID_PATTERN = /^-?\d+$/;

function parseChatId(raw: string | null): bigint | null {
    if (raw === null) {
        return null;
    }
    if (!CHAT_ID_PATTERN.test(raw)) {
        throw new ArgumentInvalidError('qualityReport.chatId must be an integer string');
    }
    return BigInt(raw);
}

/** Настройки отчёта качества: значения конфига профиля (группа — `qualityReportChatId` профиля); бот настроен при наличии `TELEGRAM_BOT_TOKEN`. */
export class QualityReportSettings extends QualityReportSettingsPort {
    readonly projectId: string;
    readonly mainMetricGroupId: string;
    readonly chatId: bigint | null;
    readonly isBotConfigured: boolean;
    readonly targetPercent: number;
    readonly stableDeltaPercent: number;
    readonly reservationMs: number;
    readonly cron: string;
    readonly attempts: number;
    readonly backoffMs: number;

    constructor(values: QualityReportSettingsValues, isBotConfigured: boolean) {
        super();
        this.projectId = values.projectId;
        this.mainMetricGroupId = values.mainMetricGroupId;
        this.chatId = parseChatId(values.chatId);
        this.isBotConfigured = isBotConfigured;
        this.targetPercent = values.targetPercent;
        this.stableDeltaPercent = values.stableDeltaPercent;
        this.reservationMs = values.reservationMs;
        this.cron = values.cron;
        this.attempts = values.attempts;
        this.backoffMs = values.backoffMs;
    }

    static fromConfig(config: ConfigService<Env, true>): QualityReportSettings {
        const profile = VOCAL_AI_CONFIG.forProfile(configProfile(config));
        const token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
        return new QualityReportSettings(
            { ...profile.qualityReport, chatId: profile.qualityReportChatId },
            token !== undefined && token !== '',
        );
    }
}
