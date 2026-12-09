import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEWED_PER_TARGET, MAX_VIEWED_CAP, TARGET_MAX } from '../domain/screening-plan';
import { recruitingConfig } from '../recruiting.config';

describe('recruitingConfig', () => {
    it.each(['development', 'production'] as const)('has spec values in %s', (profile) => {
        const config = recruitingConfig.forProfile(profile);

        expect(config.batchSize).toBe(10);
        expect(config.targetMax).toBe(200);
        expect(config.maxViewedCap).toBe(2000);
        expect(config.defaultViewedPerTarget).toBe(20);
        expect(config.stepAttempts).toBe(5);
        expect(config.stepBackoffMs).toBe(30_000);
        expect(config.hhRetries).toBe(3);
        expect(config.specialistModel.name).not.toBe('');
        expect(config.evaluatorModel.name).not.toBe('');
    });

    it('agrees with the plan limits of the domain', () => {
        const config = recruitingConfig.base;

        expect(config.targetMax).toBe(TARGET_MAX);
        expect(config.maxViewedCap).toBe(MAX_VIEWED_CAP);
        expect(config.defaultViewedPerTarget).toBe(DEFAULT_VIEWED_PER_TARGET);
    });
});
