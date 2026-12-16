import type { ConfigService } from '@nestjs/config';
import { configProfile } from '../../../../shared/config/config-profile';
import type { Env } from '../../../../shared/config/env.schema';
import { VOCAL_AI_CONFIG, type VocalAiBaseConfig } from '../../vocal-ai.config';

const REDACTED = '[redacted]';

function optionalSecret(value: string | undefined): string {
    return value ?? '';
}

export interface VocalAiSettingsValues extends VocalAiBaseConfig {
    readonly baseUrl: string;
    readonly synergyLogin: string;
    readonly synergyPassword: string;
}

/** Настройки модуля: значения конфига профиля плюс URL и учётные данные из env. */
export class VocalAiSettings implements VocalAiSettingsValues {
    readonly baseUrl: string;
    readonly synergyLogin: string;
    readonly synergyPassword: string;
    readonly projectIds: readonly string[];
    readonly syncIntervalMinutes: number;
    readonly syncAttempts: number;
    readonly syncBackoffMs: number;
    readonly backfillFromDate: string | null;
    readonly detailRatePerSecond: number;
    readonly detailAttempts: number;
    readonly detailBackoffMs: number;
    readonly detailSweepBatch: number;
    readonly referenceSyncCron: string;
    readonly analyticsStatementTimeoutMs: number;
    readonly toolResponseMaxChars: number;
    readonly qualityReport: VocalAiBaseConfig['qualityReport'];
    readonly personalReport: VocalAiBaseConfig['personalReport'];

    constructor(values: VocalAiSettingsValues) {
        this.baseUrl = values.baseUrl;
        this.synergyLogin = values.synergyLogin;
        this.synergyPassword = values.synergyPassword;
        this.projectIds = values.projectIds;
        this.syncIntervalMinutes = values.syncIntervalMinutes;
        this.syncAttempts = values.syncAttempts;
        this.syncBackoffMs = values.syncBackoffMs;
        this.backfillFromDate = values.backfillFromDate;
        this.detailRatePerSecond = values.detailRatePerSecond;
        this.detailAttempts = values.detailAttempts;
        this.detailBackoffMs = values.detailBackoffMs;
        this.detailSweepBatch = values.detailSweepBatch;
        this.referenceSyncCron = values.referenceSyncCron;
        this.analyticsStatementTimeoutMs = values.analyticsStatementTimeoutMs;
        this.toolResponseMaxChars = values.toolResponseMaxChars;
        this.qualityReport = values.qualityReport;
        this.personalReport = values.personalReport;
    }

    toJSON(): Record<string, unknown> {
        return { ...(this as Record<string, unknown>), synergyPassword: REDACTED };
    }

    static fromConfig(config: ConfigService<Env, true>): VocalAiSettings {
        const profileValues = VOCAL_AI_CONFIG.forProfile(configProfile(config));
        return new VocalAiSettings({
            ...profileValues,
            baseUrl: config.get('VOCAL_AI_BASE_URL', { infer: true }),
            synergyLogin: optionalSecret(config.get('VOCAL_AI_SYNERGY_LOGIN', { infer: true })),
            synergyPassword: optionalSecret(
                config.get('VOCAL_AI_SYNERGY_PASSWORD', { infer: true }),
            ),
        });
    }
}
