import { describe, expect, it } from 'vitest';
import { VOCAL_AI_CONFIG } from './vocal-ai.config';

describe('VOCAL_AI_CONFIG', () => {
    it('base сохраняет прежние дефолты VOCAL_AI_*', () => {
        expect(VOCAL_AI_CONFIG.base).toEqual({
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
        });
    });

    it('оба профиля совпадают с base: различий нет', () => {
        expect(VOCAL_AI_CONFIG.forProfile('development')).toEqual(VOCAL_AI_CONFIG.base);
        expect(VOCAL_AI_CONFIG.forProfile('production')).toEqual(VOCAL_AI_CONFIG.base);
    });

    it('projectIds заданы одинаково в обоих профилях', () => {
        const ids = ['663', '252', '292', '363', '474', '515', '558', '571'];
        expect(VOCAL_AI_CONFIG.forProfile('development').projectIds).toEqual(ids);
        expect(VOCAL_AI_CONFIG.forProfile('production').projectIds).toEqual(ids);
    });

    it('не содержит URL, логина и пароля', () => {
        const keys = Object.keys(VOCAL_AI_CONFIG.base);
        expect(keys).not.toContain('baseUrl');
        expect(keys).not.toContain('synergyLogin');
        expect(keys).not.toContain('synergyPassword');
    });
});
