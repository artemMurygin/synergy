import type { ConfigService } from '@nestjs/config';
import { configProfile } from '../../../../shared/config/config-profile';
import type { Env } from '../../../../shared/config/env.schema';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { QualityReportSettingsPort } from '../../application/quality-report/quality-report-settings.port';
import { VOCAL_AI_CONFIG, type QualityReportConfig } from '../../vocal-ai.config';

export type QualityReportSettingsValues = QualityReportConfig;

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

/** Настройки отчёта качества: значения конфига профиля; бот считается настроенным при наличии `TELEGRAM_BOT_TOKEN`. */
export class QualityReportSettings extends QualityReportSettingsPort {
    readonly projectId: string;
    readonly chatId: bigint | null;
    readonly isBotConfigured: boolean;
    readonly belowThresholdPercent: number;
    readonly stableDeltaPercent: number;
    readonly reservationMs: number;
    readonly cron: string;
    readonly attempts: number;
    readonly backoffMs: number;

    constructor(values: QualityReportSettingsValues, isBotConfigured: boolean) {
        super();
        this.projectId = values.projectId;
        this.chatId = parseChatId(values.chatId);
        this.isBotConfigured = isBotConfigured;
        this.belowThresholdPercent = values.belowThresholdPercent;
        this.stableDeltaPercent = values.stableDeltaPercent;
        this.reservationMs = values.reservationMs;
        this.cron = values.cron;
        this.attempts = values.attempts;
        this.backoffMs = values.backoffMs;
    }

    static fromConfig(config: ConfigService<Env, true>): QualityReportSettings {
        const { qualityReport } = VOCAL_AI_CONFIG.forProfile(configProfile(config));
        const token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
        return new QualityReportSettings(qualityReport, token !== undefined && token !== '');
    }
}
