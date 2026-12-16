import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { validateEnv, type Env } from '../../../../../shared/config/env.schema';
import { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import {
    PersonalReportSettings,
    type PersonalReportSettingsValues,
} from '../../../infrastructure/config/personal-report-settings';
import { VOCAL_AI_CONFIG } from '../../../vocal-ai.config';

const REQUIRED_ENV = {
    POSTGRES_URL: 'postgresql://audit:audit@localhost:5432/audit_agent',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
};

const configFrom = (raw: Record<string, unknown>): ConfigService<Env, true> =>
    new ConfigService<Env, true>(validateEnv({ ...REQUIRED_ENV, ...raw }));

/** Без validateEnv: NODE_ENV=production требует продовых секретов, а здесь проверяется только выбор профиля. */
const rawConfig = (raw: Record<string, unknown>): ConfigService<Env, true> =>
    new ConfigService<Env, true>({ ...validateEnv(REQUIRED_ENV), ...raw });

const values = (
    overrides: Partial<PersonalReportSettingsValues> = {},
): PersonalReportSettingsValues => ({
    qualityReport: VOCAL_AI_CONFIG.base.qualityReport,
    personalReport: VOCAL_AI_CONFIG.base.personalReport,
    recipientUserIds: ['u-1', 'u-2'],
    testChatId: '-5435298211',
    ...overrides,
});

describe('PersonalReportSettings', () => {
    it('реализует порт и отдаёт значения конфига', () => {
        const settings = new PersonalReportSettings(values(), true);

        expect(settings).toBeInstanceOf(PersonalReportSettingsPort);
        expect(settings.projectId).toBe('515');
        expect(settings.mainMetricGroupId).toBe('2462');
        expect(settings.targetPercent).toBe(90);
        expect(settings.stableDeltaPercent).toBe(0.5);
        expect(settings.reservationMs).toBe(120_000);
        expect(settings.attempts).toBe(5);
        expect(settings.backoffMs).toBe(60_000);
        expect(settings.cron).toBe('0 9 * * *');
        expect(settings.maxMistakes).toBe(3);
        expect(settings.maxReasonsPerMistake).toBe(5);
        expect(settings.reasonMaxChars).toBe(400);
        expect(settings.mistakeTextMaxChars).toBe(120);
        expect(settings.messageMaxChars).toBe(3900);
        expect(settings.llm).toEqual({
            model: 'anthropic/claude-sonnet-4.5',
            timeoutMs: 30_000,
            concurrency: 4,
            enabled: true,
        });
    });

    it('белый список — Set, тестовый чат — bigint', () => {
        const settings = new PersonalReportSettings(values(), true);

        expect(settings.recipientUserIds).toBeInstanceOf(Set);
        expect(settings.recipientUserIds.has('u-1')).toBe(true);
        expect(settings.recipientUserIds.has('u-3')).toBe(false);
        expect(settings.testChatId).toBe(-5435298211n);
    });

    it('некорректный тестовый чат даёт ошибку при создании', () => {
        expect(() => new PersonalReportSettings(values({ testChatId: 'abc' }), true)).toThrow();
        expect(() => new PersonalReportSettings(values({ testChatId: '' }), true)).toThrow();
    });

    it('isBotConfigured: наличие TELEGRAM_BOT_TOKEN', () => {
        expect(
            PersonalReportSettings.fromConfig(configFrom({ TELEGRAM_BOT_TOKEN: '123456:token' }))
                .isBotConfigured,
        ).toBe(true);
        expect(PersonalReportSettings.fromConfig(configFrom({})).isBotConfigured).toBe(false);
    });

    it('локально и на dev-стенде белый список пуст', () => {
        expect(PersonalReportSettings.fromConfig(configFrom({})).recipientUserIds.size).toBe(0);
        expect(
            PersonalReportSettings.fromConfig(rawConfig({ NODE_ENV: 'production', APP_ENV: 'dev' }))
                .recipientUserIds.size,
        ).toBe(0);
    });

    it('APP_ENV=prod: белый список из профиля production', () => {
        const settings = PersonalReportSettings.fromConfig(
            rawConfig({ NODE_ENV: 'production', APP_ENV: 'prod' }),
        );

        expect(settings.recipientUserIds.size).toBe(1);
        expect(settings.testChatId).toBe(-5435298211n);
    });
});
