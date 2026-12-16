import { describe, expect, it } from 'vitest';
import { ESSAY_CHECK_CONFIG, essayCheckSettings } from './essay-check.config';

describe('ESSAY_CHECK_CONFIG', () => {
    it('keeps the shared defaults in base', () => {
        expect(ESSAY_CHECK_CONFIG.base).toEqual({
            model: 'anthropic/claude-sonnet-4.5',
            llmTimeoutSec: 90,
            maxFileMb: 10,
            rateWindowMinutes: 60,
            retentionDays: 3,
            staleMinutes: 10,
            concurrency: 4,
            purgeCron: '30 3 * * *',
        });
    });

    it('turns the submission limit off in development', () => {
        expect(ESSAY_CHECK_CONFIG.forProfile('development').rateLimit).toBeNull();
    });

    it('limits submissions to 5 per window in production', () => {
        expect(ESSAY_CHECK_CONFIG.forProfile('production').rateLimit).toBe(5);
    });
});

describe('essayCheckSettings', () => {
    it('converts the units: seconds to ms, MB to bytes', () => {
        expect(essayCheckSettings('production')).toEqual({
            modelName: 'anthropic/claude-sonnet-4.5',
            llmTimeoutMs: 90_000,
            maxFileBytes: 10 * 1024 * 1024,
            rateLimit: 5,
            rateWindowMinutes: 60,
            retentionDays: 3,
            staleMinutes: 10,
        });
    });

    it('has no submission limit in development', () => {
        expect(essayCheckSettings('development').rateLimit).toBeNull();
    });
});
