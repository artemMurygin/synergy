import { EssayCheck } from '../domain/essay-check';
import { EssayCheckInvalidInputError, EssayCheckRateLimitedError } from '../domain/errors';
import type { EssaySource } from '../domain/essay-source';
import { EssayText } from '../domain/essay-text';
import { EssayTopic } from '../domain/essay-topic';
import type { EssayCheckQueue } from '../domain/ports/essay-check-queue.port';
import type { EssayCheckRateLimiter } from '../domain/ports/essay-check-rate-limiter.port';
import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';
import type { EssayTextExtractor } from '../domain/ports/essay-text-extractor.port';

export interface SubmitEssayCheckDeps {
    readonly repository: EssayCheckRepository;
    readonly queue: EssayCheckQueue;
    readonly rateLimiter: EssayCheckRateLimiter;
    readonly extractor: EssayTextExtractor;
    readonly retentionDays: number;
    readonly now: () => Date;
    readonly generateId: () => string;
}

export interface SubmitEssayCheckInput {
    readonly topic: string;
    readonly text?: string;
    readonly file?: { buffer: Buffer; fileName: string };
    readonly clientIp: string;
}

export class SubmitEssayCheckUseCase {
    constructor(private readonly deps: SubmitEssayCheckDeps) {}

    async execute(input: SubmitEssayCheckInput): Promise<{ id: string; status: 'queued' }> {
        const { text, file } = input;
        const hasText = text !== undefined;
        if (hasText === (file !== undefined)) {
            throw new EssayCheckInvalidInputError('Provide exactly one of text or file');
        }

        // The topic is checked before the expensive file parsing.
        const topic = EssayTopic.create(input.topic);

        let raw: string;
        let source: EssaySource;
        if (file) {
            // Parsing a file is expensive: the limit is consumed before it, otherwise
            // requests that fail validation would never be limited.
            await this.consumeLimit(input.clientIp);
            const extracted = await this.deps.extractor.extract(file);
            raw = extracted.text;
            source = extracted.source;
        } else {
            raw = text ?? '';
            source = 'text';
        }

        const essay = EssayText.create(raw);
        if (!file) await this.consumeLimit(input.clientIp);

        const check = EssayCheck.create({
            id: this.deps.generateId(),
            topic,
            essay,
            source,
            now: this.deps.now(),
            retentionDays: this.deps.retentionDays,
        });
        await this.deps.repository.save(check);
        await this.deps.queue.enqueue(check.id);
        return { id: check.id, status: 'queued' };
    }

    private async consumeLimit(clientIp: string): Promise<void> {
        const decision = await this.deps.rateLimiter.consume(clientIp);
        if (!decision.allowed) throw new EssayCheckRateLimitedError(decision.retryAfterSec);
    }
}
