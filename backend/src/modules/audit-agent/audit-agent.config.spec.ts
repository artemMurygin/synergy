import { describe, expect, it } from 'vitest';
import { AUDIT_AGENT_CONFIG } from './audit-agent.config';

describe('AUDIT_AGENT_CONFIG', () => {
    it.each(['development', 'production'] as const)('keeps the current values in %s', (profile) => {
        expect(AUDIT_AGENT_CONFIG.forProfile(profile)).toEqual({
            model: { name: 'gpt-4o-mini', provider: 'omniroute' },
            dealSync: {
                intervalMinutes: 60,
                defaultWindowMinutes: 60,
                attempts: 3,
                backoffMs: 5000,
            },
            audit: { attempts: 3, backoffMs: 10000 },
            notification: { attempts: 5, backoffMs: 5000 },
        });
    });
});
