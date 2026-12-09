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

/**
 * Настройки отчёта качества: значения конфига профиля; группа — `VOCAL_AI_QUALITY_REPORT_CHAT_ID` из env, иначе `qualityReport.chatId`
 * (дев-стенды и прод оба с `NODE_ENV=production`, поэтому группа задаётся окружением). Бот настроен при наличии `TELEGRAM_BOT_TOKEN`.
 */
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
        const { qualityReport } = VOCAL_AI_CONFIG.forProfile(configProfile(config));
        const token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
        // ConfigService.get читает process.env напрямую: пустая строка из Helm не отброшена валидацией.
        const envChatId = config.get('VOCAL_AI_QUALITY_REPORT_CHAT_ID', { infer: true });
        const chatId =
            envChatId === undefined || envChatId === '' ? qualityReport.chatId : envChatId;
        return new QualityReportSettings(
            { ...qualityReport, chatId },
            token !== undefined && token !== '',
        );
    }
}
