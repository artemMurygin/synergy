import type {
    EssayCheckRateLimiter,
    RateLimitDecision,
} from '../../domain/ports/essay-check-rate-limiter.port';

/** Пропускает все отправки: лимит выключен профилем конфига (`rateLimit: null`). */
export class UnlimitedEssayCheckRateLimiter implements EssayCheckRateLimiter {
    consume(): Promise<RateLimitDecision> {
        return Promise.resolve({ allowed: true });
    }
}
