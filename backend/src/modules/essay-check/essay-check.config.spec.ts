import { describe, expect, it } from 'vitest';
import { ESSAY_CHECK_CONFIG, essayCheckSettings } from './essay-check.config';

describe('ESSAY_CHECK_CONFIG', () => {
    it('keeps the former ESSAY_CHECK_* defaults in base', () => {
        expect(ESSAY_CHECK_CONFIG.base).toEqual({
            model: 'anthropic/claude-sonnet-4.5',
            llmTimeoutSec: 90,
            maxFileMb: 10,
            rateLimit: 5,
            rateWindowMinutes: 60,
            retentionDays: 3,
            staleMinutes: 10,
            concurrency: 4,
            purgeCron: '30 3 * * *',
        });
    });

    it.each(['development', 'production'] as const)('has the same values in %s', (profile) => {
        expect(ESSAY_CHECK_CONFIG.forProfile(profile)).toEqual(ESSAY_CHECK_CONFIG.base);
    });
});

describe('essayCheckSettings', () => {
    it('converts the units: seconds to ms, MB to bytes', () => {
        expect(essayCheckSettings()).toEqual({
            modelName: 'anthropic/claude-sonnet-4.5',
            llmTimeoutMs: 90_000,
            maxFileBytes: 10 * 1024 * 1024,
            rateLimit: 5,
            rateWindowMinutes: 60,
            retentionDays: 3,
            staleMinutes: 10,
        });
    });
});
