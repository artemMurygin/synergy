import { describe, expect, it } from 'vitest';
import { AUTH_CONFIG } from './auth.config';

describe('AUTH_CONFIG', () => {
    it.each(['development', 'production'] as const)('keeps current values in %s', (profile) => {
        expect(AUTH_CONFIG.forProfile(profile)).toEqual({
            accessTtl: '15m',
            refreshTtl: '14d',
            refreshGraceSeconds: 10,
            loginMaxAttempts: 15,
            loginWindowMinutes: 15,
        });
    });
});
