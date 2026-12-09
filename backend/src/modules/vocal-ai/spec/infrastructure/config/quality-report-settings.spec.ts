import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { validateEnv, type Env } from '../../../../../shared/config/env.schema';
import { QualityReportSettingsPort } from '../../../application/quality-report/quality-report-settings.port';
import {
    QualityReportSettings,
    type QualityReportSettingsValues,
} from '../../../infrastructure/config/quality-report-settings';
import { VOCAL_AI_CONFIG } from '../../../vocal-ai.config';

const REQUIRED_ENV = {
    POSTGRES_URL: 'postgresql://audit:audit@localhost:5432/audit_agent',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
};

const configFrom = (raw: Record<string, unknown>): ConfigService<Env, true> =>
    new ConfigService<Env, true>(validateEnv({ ...REQUIRED_ENV, ...raw }));

const values = (
    overrides: Partial<QualityReportSettingsValues> = {},
): QualityReportSettingsValues => ({
    ...VOCAL_AI_CONFIG.base.qualityReport,
    ...overrides,
});

describe('VOCAL_AI_CONFIG.qualityReport', () => {
    it('содержит значения по умолчанию', () => {
        expect(VOCAL_AI_CONFIG.base.qualityReport).toEqual({
            cron: '0 9 * * *',
            projectId: '515',
            mainMetricGroupId: '2462',
            chatId: null,
            targetPercent: 90,
            stableDeltaPercent: 0.5,
            reservationMs: 120_000,
            attempts: 5,
            backoffMs: 60_000,
        });
    });
});

describe('QualityReportSettings', () => {
    it('реализует порт и отдаёт значения конфига', () => {
        const settings = new QualityReportSettings(values(), true);

        expect(settings).toBeInstanceOf(QualityReportSettingsPort);
        expect(settings.projectId).toBe('515');
        expect(settings.targetPercent).toBe(90);
        expect(settings.stableDeltaPercent).toBe(0.5);
        expect(settings.reservationMs).toBe(120_000);
        expect(settings.cron).toBe('0 9 * * *');
        expect(settings.attempts).toBe(5);
        expect(settings.backoffMs).toBe(60_000);
    });

    it('chatId null остаётся null', () => {
        expect(new QualityReportSettings(values({ chatId: null }), true).chatId).toBeNull();
    });

    it('chatId строкой превращается в bigint', () => {
        const settings = new QualityReportSettings(values({ chatId: '-1001234567890' }), true);

        expect(settings.chatId).toBe(-1001234567890n);
    });

    it('некорректный chatId даёт ошибку при создании', () => {
        expect(() => new QualityReportSettings(values({ chatId: 'abc' }), true)).toThrow();
        expect(() => new QualityReportSettings(values({ chatId: '12.5' }), true)).toThrow();
        expect(() => new QualityReportSettings(values({ chatId: '' }), true)).toThrow();
    });

    it('isBotConfigured: есть TELEGRAM_BOT_TOKEN', () => {
        const settings = QualityReportSettings.fromConfig(
            configFrom({ TELEGRAM_BOT_TOKEN: '123456:token' }),
        );

        expect(settings.isBotConfigured).toBe(true);
        expect(settings.chatId).toBeNull();
    });

    it('VOCAL_AI_QUALITY_REPORT_CHAT_ID из env важнее qualityReport.chatId конфига', () => {
        const settings = QualityReportSettings.fromConfig(
            configFrom({ VOCAL_AI_QUALITY_REPORT_CHAT_ID: '-1003289675141' }),
        );

        expect(settings.chatId).toBe(-1003289675141n);
    });

    it('пустой VOCAL_AI_QUALITY_REPORT_CHAT_ID (так его отдаёт Helm деву) — как отсутствие, старт не падает', () => {
        const raw = new ConfigService<Env, true>({
            ...validateEnv(REQUIRED_ENV),
            VOCAL_AI_QUALITY_REPORT_CHAT_ID: '',
        });

        expect(QualityReportSettings.fromConfig(raw).chatId).toBeNull();
    });

    it('без VOCAL_AI_QUALITY_REPORT_CHAT_ID берётся qualityReport.chatId (по умолчанию null)', () => {
        expect(QualityReportSettings.fromConfig(configFrom({})).chatId).toBeNull();
    });

    it('isBotConfigured: токена нет', () => {
        const settings = QualityReportSettings.fromConfig(configFrom({}));

        expect(settings.isBotConfigured).toBe(false);
    });
});
