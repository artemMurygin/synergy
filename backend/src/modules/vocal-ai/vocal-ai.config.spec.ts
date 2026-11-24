import { describe, expect, it } from 'vitest';
import { VOCAL_AI_CONFIG } from './vocal-ai.config';

describe('VOCAL_AI_CONFIG', () => {
    it('base сохраняет прежние дефолты VOCAL_AI_*', () => {
        expect(VOCAL_AI_CONFIG.base).toEqual({
            projectIds: [],
            syncIntervalMinutes: 5,
            syncAttempts: 3,
            syncBackoffMs: 5000,
            backfillFromDate: null,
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

    it('projectIds пуст в обоих профилях: синк не запускается', () => {
        expect(VOCAL_AI_CONFIG.forProfile('development').projectIds).toEqual([]);
        expect(VOCAL_AI_CONFIG.forProfile('production').projectIds).toEqual([]);
    });

    it('не содержит URL, логина и пароля', () => {
        const keys = Object.keys(VOCAL_AI_CONFIG.base);
        expect(keys).not.toContain('baseUrl');
        expect(keys).not.toContain('synergyLogin');
        expect(keys).not.toContain('synergyPassword');
    });
});
