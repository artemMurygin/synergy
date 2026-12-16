import { describe, expect, it } from 'vitest';
import { VOCAL_AI_CONFIG } from './vocal-ai.config';

describe('VOCAL_AI_CONFIG', () => {
    it('base содержит настройки синка и аналитики', () => {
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
            qualityReport: {
                cron: '0 9 * * *',
                projectId: '515',
                mainMetricGroupId: '2462',
                targetPercent: 90,
                stableDeltaPercent: 0.5,
                reservationMs: 120_000,
                attempts: 5,
                backoffMs: 60_000,
            },
            personalReport: {
                cron: '0 9 * * *',
                maxMistakes: 3,
                maxReasonsPerMistake: 5,
                reasonMaxChars: 400,
                mistakeTextMaxChars: 120,
                messageMaxChars: 3900,
                llm: {
                    model: 'anthropic/claude-sonnet-4.5',
                    timeoutMs: 30_000,
                    concurrency: 4,
                    enabled: true,
                },
            },
        });
    });

    it('профили отличаются группой отчёта качества и получателями персонального отчёта', () => {
        expect(VOCAL_AI_CONFIG.forProfile('development')).toEqual({
            ...VOCAL_AI_CONFIG.base,
            qualityReportChatId: null,
            personalReportRecipientUserIds: [],
            personalReportTestChatId: '-5435298211',
        });
        expect(VOCAL_AI_CONFIG.forProfile('production')).toEqual({
            ...VOCAL_AI_CONFIG.base,
            qualityReportChatId: '-1003289675141',
            personalReportRecipientUserIds: ['<id пилотного РОПа>'],
            personalReportTestChatId: '-5435298211',
        });
    });

    it('projectIds заданы в обоих профилях: синк запускается', () => {
        expect(VOCAL_AI_CONFIG.forProfile('development').projectIds).not.toEqual([]);
        expect(VOCAL_AI_CONFIG.forProfile('production').projectIds).not.toEqual([]);
    });

    it('не содержит URL, логина и пароля', () => {
        const keys = Object.keys(VOCAL_AI_CONFIG.base);
        expect(keys).not.toContain('baseUrl');
        expect(keys).not.toContain('synergyLogin');
        expect(keys).not.toContain('synergyPassword');
    });
});
