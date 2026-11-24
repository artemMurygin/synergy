import { describe, expect, it } from 'vitest';
import {
    EssayCheckInvalidInputError,
    EssayCheckRateLimitedError,
    EssayFileUnreadableError,
} from '../domain/errors';
import {
    FakeEssayCheckQueue,
    FakeRateLimiter,
    FakeTextExtractor,
    InMemoryEssayCheckRepository,
} from './test-doubles';
import { SubmitEssayCheckUseCase } from './submit-essay-check.use-case';

function setup(extractor = new FakeTextExtractor()): {
    useCase: SubmitEssayCheckUseCase;
    repository: InMemoryEssayCheckRepository;
    queue: FakeEssayCheckQueue;
    rateLimiter: FakeRateLimiter;
    extractor: FakeTextExtractor;
    now: Date;
} {
    const repository = new InMemoryEssayCheckRepository();
    const queue = new FakeEssayCheckQueue();
    const rateLimiter = new FakeRateLimiter();
    const now = new Date('2026-01-10T10:00:00Z');
    const useCase = new SubmitEssayCheckUseCase({
        repository,
        queue,
        rateLimiter,
        extractor,
        retentionDays: 30,
        now: () => now,
        generateId: () => '11111111-1111-4111-8111-111111111111',
    });
    return { useCase, repository, queue, rateLimiter, extractor, now };
}

const base = { topic: 'Тема', clientIp: '1.2.3.4' };

describe('SubmitEssayCheckUseCase', () => {
    it('saves a text check and enqueues it', async () => {
        const { useCase, repository, queue, rateLimiter } = setup();
        const result = await useCase.execute({ ...base, text: 'Это короткий текст сочинения' });
        expect(result).toEqual({ id: '11111111-1111-4111-8111-111111111111', status: 'queued' });
        const saved = repository.items.get(result.id);
        expect(saved?.status).toBe('queued');
        expect(saved?.source).toBe('text');
        expect(saved?.expiresAt).toEqual(new Date('2026-02-09T10:00:00Z'));
        expect(queue.enqueued).toEqual([result.id]);
        expect(rateLimiter.consumed).toEqual(['1.2.3.4']);
    });

    it('extracts text from a file and keeps the source', async () => {
        const { useCase, repository, extractor } = setup();
        const buffer = Buffer.from('x');
        const result = await useCase.execute({ ...base, file: { buffer, fileName: 'a.docx' } });
        expect(extractor.calls).toEqual([{ buffer, fileName: 'a.docx' }]);
        expect(repository.items.get(result.id)?.source).toBe('docx');
        expect(repository.items.get(result.id)?.essay.value).toBe('extracted text');
    });

    it('rejects when both text and file are given', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({
                ...base,
                text: 'слово',
                file: { buffer: Buffer.from('x'), fileName: 'a.docx' },
            }),
        ).rejects.toBeInstanceOf(EssayCheckInvalidInputError);
    });

    it('rejects when neither text nor file is given', async () => {
        const { useCase } = setup();
        await expect(useCase.execute(base)).rejects.toBeInstanceOf(EssayCheckInvalidInputError);
    });

    it('does not consume the limit on invalid topic, text or unreadable file', async () => {
        const { useCase, rateLimiter } = setup();
        await expect(
            useCase.execute({ ...base, topic: '  ', text: 'слово' }),
        ).rejects.toBeInstanceOf(EssayCheckInvalidInputError);
        await expect(useCase.execute({ ...base, text: '123 456' })).rejects.toBeInstanceOf(
            EssayCheckInvalidInputError,
        );
        const bad = setup(new FakeTextExtractor(new EssayFileUnreadableError()));
        await expect(
            bad.useCase.execute({ ...base, file: { buffer: Buffer.from('x'), fileName: 'a.pdf' } }),
        ).rejects.toBeInstanceOf(EssayFileUnreadableError);
        expect(rateLimiter.consumed).toEqual([]);
        expect(bad.rateLimiter.consumed).toEqual([]);
    });

    it('throws rate limited with retryAfterSec and neither saves nor enqueues', async () => {
        const { useCase, repository, queue, rateLimiter } = setup();
        rateLimiter.decision = { allowed: false, retryAfterSec: 1234 };
        const error = await useCase.execute({ ...base, text: 'слово' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(EssayCheckRateLimitedError);
        expect((error as EssayCheckRateLimitedError).retryAfterSec).toBe(1234);
        expect(repository.items.size).toBe(0);
        expect(queue.enqueued).toEqual([]);
    });
});
