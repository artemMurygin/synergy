import { describe, expect, it } from 'vitest';
import { EssayCheckNotFoundError } from '../domain/errors';
import { CHECK_ID, T0, doneCheck, failedCheck, queuedCheck } from './check-fixtures';
import { GetEssayCheckUseCase } from './get-essay-check.use-case';
import { InMemoryEssayCheckRepository } from './test-doubles';

function setup(now = new Date(T0.getTime() + 60_000)): {
    useCase: GetEssayCheckUseCase;
    repository: InMemoryEssayCheckRepository;
} {
    const repository = new InMemoryEssayCheckRepository();
    const useCase = new GetEssayCheckUseCase({ repository, staleMinutes: 10, now: () => now });
    return { useCase, repository };
}

describe('GetEssayCheckUseCase', () => {
    it('returns a queued view without result', async () => {
        const { useCase, repository } = setup();
        await repository.save(queuedCheck());
        const view = await useCase.execute({ id: CHECK_ID });
        expect(view).toEqual({
            id: CHECK_ID,
            status: 'queued',
            topic: 'Тема',
            createdAt: T0.toISOString(),
        });
    });

    it('returns result and reportUrl for done', async () => {
        const { useCase, repository } = setup();
        const check = doneCheck();
        await repository.save(check);
        const view = await useCase.execute({ id: CHECK_ID });
        expect(view.status).toBe('done');
        expect(view.result).toEqual(check.result);
        expect(view.reportUrl).toBe(`/essay-checks/${CHECK_ID}/report.pdf`);
        expect(view.completedAt).toBe('2026-01-10T10:01:00.000Z');
        expect(view.error).toBeUndefined();
    });

    it('returns error for failed', async () => {
        const { useCase, repository } = setup();
        await repository.save(failedCheck());
        const view = await useCase.execute({ id: CHECK_ID });
        expect(view.status).toBe('failed');
        expect(view.error?.code).toBe('ESSAY_CHECK_FAILED');
        expect(view.result).toBeUndefined();
    });

    it('reports a stale check as failed', async () => {
        const { useCase, repository } = setup(new Date(T0.getTime() + 11 * 60_000));
        await repository.save(queuedCheck());
        const view = await useCase.execute({ id: CHECK_ID });
        expect(view.status).toBe('failed');
        expect(view.error?.code).toBe('ESSAY_CHECK_FAILED');
    });

    it('throws NotFound for a missing check', async () => {
        const { useCase } = setup();
        await expect(useCase.execute({ id: CHECK_ID })).rejects.toBeInstanceOf(
            EssayCheckNotFoundError,
        );
    });

    it('never exposes the essay text', async () => {
        const { useCase, repository } = setup();
        await repository.save(doneCheck());
        const view = await useCase.execute({ id: CHECK_ID });
        expect(JSON.stringify(view)).not.toContain('слово слово');
        expect(Object.keys(view)).not.toContain('text');
        expect(Object.keys(view)).not.toContain('essay');
    });
});
