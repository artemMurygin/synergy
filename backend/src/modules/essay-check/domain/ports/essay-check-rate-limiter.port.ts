export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSec: number };

export interface EssayCheckRateLimiter {
    consume(clientIp: string): Promise<RateLimitDecision>;
}
