import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../../../shared/config/env.schema';
import { VOCAL_AI_CONFIG } from '../../vocal-ai.config';
import { VocalAiSettings } from './vocal-ai-settings';

function configOf(values: Record<string, unknown>): ConfigService<Env, true> {
    return { get: (key: string) => values[key] } as unknown as ConfigService<Env, true>;
}

describe('VocalAiSettings.fromConfig', () => {
    it('берёт значения модуля из конфига, а URL и учётные данные из env', () => {
        const settings = VocalAiSettings.fromConfig(
            configOf({
                NODE_ENV: 'production',
                VOCAL_AI_BASE_URL: 'https://vocal.example',
                VOCAL_AI_SYNERGY_LOGIN: 'login',
                VOCAL_AI_SYNERGY_PASSWORD: 'secret',
            }),
        );
        expect(settings.baseUrl).toBe('https://vocal.example');
        expect(settings.synergyLogin).toBe('login');
        expect(settings.synergyPassword).toBe('secret');
        expect(settings.projectIds).toEqual(VOCAL_AI_CONFIG.base.projectIds);
        expect(settings.syncIntervalMinutes).toBe(VOCAL_AI_CONFIG.base.syncIntervalMinutes);
        expect(settings.detailRatePerSecond).toBe(2);
        expect(settings.detailSweepBatch).toBe(500);
        expect(settings.referenceSyncCron).toBe('0 3 * * *');
        expect(settings.analyticsStatementTimeoutMs).toBe(5000);
        expect(settings.toolResponseMaxChars).toBe(12000);
        expect(settings.backfillFromDate).toBe(VOCAL_AI_CONFIG.base.backfillFromDate);
    });

    it('без логина и пароля отдаёт пустые строки, как прежний шлюз', () => {
        const settings = VocalAiSettings.fromConfig(
            configOf({ NODE_ENV: 'development', VOCAL_AI_BASE_URL: 'https://vocal.example' }),
        );
        expect(settings.synergyLogin).toBe('');
        expect(settings.synergyPassword).toBe('');
    });

    it('игнорирует перенесённые переменные env', () => {
        const settings = VocalAiSettings.fromConfig(
            configOf({
                NODE_ENV: 'development',
                VOCAL_AI_BASE_URL: 'https://vocal.example',
                VOCAL_AI_PROJECT_IDS: ['p1'],
                VOCAL_AI_SYNC_ATTEMPTS: 99,
            }),
        );
        expect(settings.projectIds).toEqual(VOCAL_AI_CONFIG.base.projectIds);
        expect(settings.syncAttempts).toBe(3);
    });

    it('не раскрывает пароль в toJSON', () => {
        const settings = VocalAiSettings.fromConfig(
            configOf({
                NODE_ENV: 'development',
                VOCAL_AI_BASE_URL: 'https://vocal.example',
                VOCAL_AI_SYNERGY_PASSWORD: 'secret',
            }),
        );
        expect(JSON.stringify(settings)).not.toContain('secret');
    });
});
