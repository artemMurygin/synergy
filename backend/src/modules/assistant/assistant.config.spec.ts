import { describe, expect, it } from 'vitest';
import { ASSISTANT_CONFIG } from './assistant.config';

describe('ASSISTANT_CONFIG', () => {
    it('keeps the system message retry and deadline in base', () => {
        expect(ASSISTANT_CONFIG.base.systemMessageRetryMs).toBe(5_000);
        expect(ASSISTANT_CONFIG.base.systemMessageDeadlineMs).toBe(600_000);
    });

    it.each(['development', 'production'] as const)('has spec widgets off in %s', (profile) => {
        expect(ASSISTANT_CONFIG.forProfile(profile).specWidgets).toBe(false);
    });

    it.each(['development', 'production'] as const)(
        'the deadline outlives one retry in %s',
        (profile) => {
            const config = ASSISTANT_CONFIG.forProfile(profile);
            expect(config.systemMessageDeadlineMs).toBeGreaterThan(config.systemMessageRetryMs);
        },
    );
});
