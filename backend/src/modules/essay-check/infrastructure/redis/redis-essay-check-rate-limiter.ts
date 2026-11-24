import type { Redis } from 'ioredis';
import type { PinoLogger } from 'nestjs-pino';
import type {
    EssayCheckRateLimiter,
    RateLimitDecision,
} from '../../domain/ports/essay-check-rate-limiter.port';

// Fixed window: the first request sets the expiry, later ones only count.
const INCREMENT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {count, ttl}`;

export interface RedisEssayCheckRateLimiterSettings {
    /** Requests per IP in the window. */
    readonly limit: number;
    readonly windowMinutes: number;
    /** Test isolation only; production keys are `essay-check:ip:<ip>`. */
    readonly prefix?: string;
}

/** Fixed window per client IP in Redis. When Redis fails the request is allowed (fail-open). */
export class RedisEssayCheckRateLimiter implements EssayCheckRateLimiter {
    private readonly prefix: string;

    constructor(
        private readonly redis: Pick<Redis, 'eval'>,
        private readonly settings: RedisEssayCheckRateLimiterSettings,
        private readonly logger: PinoLogger,
    ) {
        this.prefix = settings.prefix ?? '';
        this.logger.setContext(RedisEssayCheckRateLimiter.name);
    }

    async consume(clientIp: string): Promise<RateLimitDecision> {
        try {
            const [count, ttlMs] = (await this.redis.eval(
                INCREMENT,
                1,
                `${this.prefix}essay-check:ip:${clientIp}`,
                this.settings.windowMinutes * 60_000,
            )) as [number, number];
            if (count <= this.settings.limit) return { allowed: true };
            return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(ttlMs / 1000)) };
        } catch (error: unknown) {
            // No IP and no error message: both can carry the address.
            this.logger.warn(
                { errorName: error instanceof Error ? error.name : 'unknown' },
                'Essay check rate limiter is unavailable, request allowed',
            );
            return { allowed: true };
        }
    }
}
