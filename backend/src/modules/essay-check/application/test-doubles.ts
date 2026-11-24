import { type EssayCheck } from '../domain/essay-check';
import type { EssayCheckQueue } from '../domain/ports/essay-check-queue.port';
import type {
    EssayCheckRateLimiter,
    RateLimitDecision,
} from '../domain/ports/essay-check-rate-limiter.port';
import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';
import type { EssayGrader } from '../domain/ports/essay-grader.port';
import type { EssayReportRenderer } from '../domain/ports/essay-report-renderer.port';
import type { EssayTextExtractor } from '../domain/ports/essay-text-extractor.port';
import type { IndependenceChecker } from '../domain/ports/independence-checker.port';
import type { IndependenceVerdict } from '../domain/independence-verdict';
import type { RawGrading } from '../domain/raw-grading';

export class InMemoryEssayCheckRepository implements EssayCheckRepository {
    readonly items = new Map<string, EssayCheck>();
    deleteExpiredCalls: Date[] = [];
    failStaleCalls: { now: Date; staleMinutes: number }[] = [];
    deleteExpiredResult = 0;
    failStaleResult = 0;

    save(check: EssayCheck): Promise<void> {
        this.items.set(check.id, check);
        return Promise.resolve();
    }
    findById(id: string): Promise<EssayCheck | null> {
        return Promise.resolve(this.items.get(id) ?? null);
    }
    update(check: EssayCheck): Promise<void> {
        this.items.set(check.id, check);
        return Promise.resolve();
    }
    deleteExpired(now: Date): Promise<number> {
        this.deleteExpiredCalls.push(now);
        return Promise.resolve(this.deleteExpiredResult);
    }
    failStale(now: Date, staleMinutes: number): Promise<number> {
        this.failStaleCalls.push({ now, staleMinutes });
        return Promise.resolve(this.failStaleResult);
    }
}

export class FakeEssayCheckQueue implements EssayCheckQueue {
    readonly enqueued: string[] = [];
    enqueue(checkId: string): Promise<void> {
        this.enqueued.push(checkId);
        return Promise.resolve();
    }
}

export class FakeRateLimiter implements EssayCheckRateLimiter {
    readonly consumed: string[] = [];
    decision: RateLimitDecision = { allowed: true };
    consume(clientIp: string): Promise<RateLimitDecision> {
        this.consumed.push(clientIp);
        return Promise.resolve(this.decision);
    }
}

export class FakeTextExtractor implements EssayTextExtractor {
    readonly calls: { buffer: Buffer; fileName: string }[] = [];
    constructor(
        private readonly outcome: { text: string; source: 'docx' | 'pdf' } | Error = {
            text: 'extracted text',
            source: 'docx',
        },
    ) {}
    extract(input: {
        buffer: Buffer;
        fileName: string;
    }): Promise<{ text: string; source: 'docx' | 'pdf' }> {
        this.calls.push(input);
        return this.outcome instanceof Error
            ? Promise.reject(this.outcome)
            : Promise.resolve(this.outcome);
    }
}

export const SAMPLE_GRADING: RawGrading = {
    independence: { passed: true, comment: 'Работа самостоятельна.' },
    k1: { passed: true, comment: 'Тема раскрыта.' },
    k2: { passed: true, comment: 'Аргументы приведены.' },
    k3: { passed: true, comment: 'Логика соблюдена.' },
    k4: { passed: true, comment: 'Речь качественная.' },
    k5Errors: [],
    summary: 'Хорошая работа.',
    recommendations: ['Продолжайте в том же духе.'],
};

export class FakeGrader implements EssayGrader {
    calls = 0;
    constructor(private readonly outcome: RawGrading | Error = SAMPLE_GRADING) {}
    grade(): Promise<RawGrading> {
        this.calls += 1;
        return this.outcome instanceof Error
            ? Promise.reject(this.outcome)
            : Promise.resolve(this.outcome);
    }
}

export class FakeIndependenceChecker implements IndependenceChecker {
    calls = 0;
    constructor(
        private readonly verdict: IndependenceVerdict = {
            passed: true,
            comment: 'Самостоятельно.',
        },
    ) {}
    check(): Promise<IndependenceVerdict> {
        this.calls += 1;
        return Promise.resolve(this.verdict);
    }
}

export class FakeReportRenderer implements EssayReportRenderer {
    readonly calls: { check: EssayCheck; generatedAt: Date }[] = [];
    render(input: { check: EssayCheck; generatedAt: Date }): Promise<Buffer> {
        this.calls.push(input);
        return Promise.resolve(Buffer.from('%PDF-fake'));
    }
}
