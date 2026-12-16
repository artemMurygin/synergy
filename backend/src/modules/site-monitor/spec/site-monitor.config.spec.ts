import { describe, expect, it } from 'vitest';
import { SITE_MONITOR_CONFIG } from '../site-monitor.config';

describe('SITE_MONITOR_CONFIG', () => {
    it.each(['development', 'production'] as const)('has spec values in %s', (profile) => {
        expect(SITE_MONITOR_CONFIG.forProfile(profile)).toEqual({
            maxBodyMb: 16,
            maxShotMb: 5,
            draftTtlHours: 24,
            shotRetentionDays: 90,
            shotLinkTtlSec: 3600,
            deliveryReservationMs: 120_000,
            defaultPageSize: 20,
            maxPageSize: 100,
            defaultRunsLimit: 30,
            maxPeriodDays: 92,
            purgeCron: '30 3 * * *',
            agentResponseMaxChars: 12000,
            analytics: {
                queryMaxRows: 200,
                queryTimeoutMs: 5000,
                queryWorkMemMb: 32,
                queryPoolSize: 2,
                queryCellMaxChars: 300,
            },
            telegramChatId: -5539981317n,
        });
    });
});
