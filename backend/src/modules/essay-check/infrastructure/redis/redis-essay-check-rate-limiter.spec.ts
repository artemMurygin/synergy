import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestRedis, disconnectTestRedis } from '../../../../shared/testing/test-redis';
import { recordingLogger } from '../../../transcription/application/test-doubles';
import { RedisEssayCheckRateLimiter } from './redis-essay-check-rate-limiter';

describe('RedisEssayCheckRateLimiter', () => {
    const prefix = `test:${randomUUID()}:`;
    let redis: Redis | null = null;

    beforeAll(async () => {
        redis = await connectTestRedis();
    });
    afterAll(async () => {
        await disconnectTestRedis(redis, [`${prefix}*`]);
    });

    const make = (
        limit: number,
        client: Pick<Redis, 'eval'>,
        log = recordingLogger(),
        windowMinutes = 60,
    ): RedisEssayCheckRateLimiter =>
        new RedisEssayCheckRateLimiter(client, { limit, windowMinutes, prefix }, log.logger);

    it('allows up to the limit, the next request is denied with retryAfterSec by TTL', async (ctx) => {
        if (redis === null) return ctx.skip();
        const limiter = make(5, redis);
        for (let i = 0; i < 5; i++) {
            expect(await limiter.consume('1.2.3.4')).toEqual({ allowed: true });
        }
        const denied = await limiter.consume('1.2.3.4');
        expect(denied.allowed).toBe(false);
        if (denied.allowed) return;
        expect(denied.retryAfterSec).toBeGreaterThan(3590);
        expect(denied.retryAfterSec).toBeLessThanOrEqual(3600);
    });

    it('counts IPs independently and keeps the window under essay-check:ip:<ip>', async (ctx) => {
        if (redis === null) return ctx.skip();
        const limiter = make(1, redis);
        expect((await limiter.consume('9.9.9.9')).allowed).toBe(true);
        expect((await limiter.consume('9.9.9.9')).allowed).toBe(false);
        expect((await limiter.consume('8.8.8.8')).allowed).toBe(true);
        const ttl = await redis.pttl(`${prefix}essay-check:ip:9.9.9.9`);
        expect(ttl).toBeGreaterThan(3_590_000);
        expect(ttl).toBeLessThanOrEqual(3_600_000);
    });

    it('builds the key essay-check:ip:<ip> and uses the window in ms', async () => {
        const evalFn = vi.fn().mockResolvedValue([1, 3_600_000]);
        const limiter = new RedisEssayCheckRateLimiter(
            { eval: evalFn },
            { limit: 5, windowMinutes: 60 },
            recordingLogger().logger,
        );
        await limiter.consume('7.7.7.7');
        expect(evalFn.mock.calls[0].slice(1)).toEqual([1, 'essay-check:ip:7.7.7.7', 3_600_000]);
    });

    it('allows the request and warns without the IP when Redis is unavailable', async () => {
        const log = recordingLogger();
        const broken = { eval: () => Promise.reject(new Error('ECONNREFUSED 5.6.7.8')) };
        const decision = await make(1, broken, log).consume('5.6.7.8');
        expect(decision).toEqual({ allowed: true });
        expect(log.warn).toHaveBeenCalledTimes(1);
        expect(log.dump()).not.toContain('5.6.7.8');
    });
});
