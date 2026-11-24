import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../config/env.schema';
import { ArgumentOutOfRangeError } from '../../errors';
import { OutboxSettings } from './outbox-settings';

const base = { pollIntervalMs: 1000, batchSize: 10, maxAttempts: 3, retentionDays: 7 };

describe('OutboxSettings', () => {
    it('keeps the default handler timeout shorter than the default lease', () => {
        const settings = new OutboxSettings(base);

        expect(settings.handlerTimeoutMs).toBeLessThan(settings.claimLeaseMs);
    });

    it('rejects a handler timeout that does not fit into the claim lease', () => {
        expect(
            () => new OutboxSettings({ ...base, claimLeaseMs: 10_000, handlerTimeoutMs: 10_000 }),
        ).toThrow(ArgumentOutOfRangeError);
    });
});

describe('OutboxSettings.fromConfig', () => {
    it('берёт значения из OUTBOX_CONFIG, а не из env', () => {
        const config = { get: () => 1 } as unknown as ConfigService<Env, true>;

        const settings = OutboxSettings.fromConfig(config);

        expect(settings.pollIntervalMs).toBe(1000);
        expect(settings.batchSize).toBe(50);
        expect(settings.maxAttempts).toBe(10);
        expect(settings.retentionDays).toBe(7);
    });
});
