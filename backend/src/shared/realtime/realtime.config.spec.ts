import { describe, expect, it } from 'vitest';
import { REALTIME_CONFIG } from './realtime.config';

describe('REALTIME_CONFIG', () => {
    it('пинг WebSocket 20 000 мс', () => {
        expect(REALTIME_CONFIG.base.wsPingIntervalMs).toBe(20_000);
    });

    it.each(['development', 'production'] as const)(
        'пинг не больше 25 000 мс в профиле %s',
        (profile) => {
            expect(REALTIME_CONFIG.forProfile(profile).wsPingIntervalMs).toBeLessThanOrEqual(
                25_000,
            );
        },
    );
});
