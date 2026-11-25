import { describe, expect, it } from 'vitest';
import { EnvAuthHttpSettings, EnvLoginThrottlerLimits } from './env-auth-http-settings';

describe('EnvAuthHttpSettings', () => {
    it('takes allowed origins from env', () => {
        const values: Record<string, unknown> = { AUTH_ALLOWED_ORIGINS: ['https://a.example'] };
        const settings = new EnvAuthHttpSettings({ get: (k: string) => values[k] } as never);
        expect(settings.allowedOrigins).toEqual(['https://a.example']);
    });
});

describe('EnvLoginThrottlerLimits', () => {
    it('uses 15 attempts per 15 minutes from AUTH_CONFIG', () => {
        const limits = new EnvLoginThrottlerLimits();
        expect(limits.maxAttempts).toBe(15);
        expect(limits.windowMs).toBe(15 * 60_000);
    });
});
