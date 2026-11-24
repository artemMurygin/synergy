import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env.schema';
import { RealtimeSettings } from './realtime-settings';

function configOf(values: Record<string, unknown>): ConfigService<Env, true> {
    const config: Pick<ConfigService, 'get'> = { get: (key: string) => values[key] };
    return config as ConfigService<Env, true>;
}

describe('RealtimeSettings.fromConfig', () => {
    it('пинг из REALTIME_CONFIG, origins из env; NOTIFICATIONS_WS_PING_INTERVAL_MS игнорируется', () => {
        const settings = RealtimeSettings.fromConfig(
            configOf({
                AUTH_ALLOWED_ORIGINS: ['https://a.example'],
                NOTIFICATIONS_WS_PING_INTERVAL_MS: 1,
            }),
        );

        expect(settings.pingIntervalMs).toBe(20_000);
        expect(settings.allowedOrigins).toEqual(['https://a.example']);
    });
});
