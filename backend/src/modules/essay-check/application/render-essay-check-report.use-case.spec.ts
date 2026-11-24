import { describe, expect, it } from 'vitest';
import { EssayCheckNotFoundError, EssayCheckNotReadyError } from '../domain/errors';
import { CHECK_ID, doneCheck, failedCheck, queuedCheck } from './check-fixtures';
import { RenderEssayCheckReportUseCase } from './render-essay-check-report.use-case';
import { FakeReportRenderer, InMemoryEssayCheckRepository } from './test-doubles';

function setup(): {
    useCase: RenderEssayCheckReportUseCase;
    repository: InMemoryEssayCheckRepository;
    renderer: FakeReportRenderer;
    now: Date;
} {
    const repository = new InMemoryEssayCheckRepository();
    const renderer = new FakeReportRenderer();
    const now = new Date('2026-03-05T21:30:00Z');
    const useCase = new RenderEssayCheckReportUseCase({ repository, renderer, now: () => now });
    return { useCase, repository, renderer, now };
}

describe('RenderEssayCheckReportUseCase', () => {
    it('renders a done check with a dated file name', async () => {
        const { useCase, repository, renderer, now } = setup();
        await repository.save(doneCheck());
        const out = await useCase.execute({ id: CHECK_ID });
        expect(out.fileName).toBe('essay-check-2026-03-05.pdf');
        expect(out.buffer.toString()).toBe('%PDF-fake');
        expect(renderer.calls[0].generatedAt).toEqual(now);
    });

    it.each([
        ['queued', queuedCheck],
        ['failed', failedCheck],
    ])('rejects a %s check as not ready', async (_n, make) => {
        const { useCase, repository, renderer } = setup();
        await repository.save(make());
        await expect(useCase.execute({ id: CHECK_ID })).rejects.toBeInstanceOf(
            EssayCheckNotReadyError,
        );
        expect(renderer.calls).toEqual([]);
    });

    it('throws NotFound for a missing check', async () => {
        const { useCase } = setup();
        await expect(useCase.execute({ id: CHECK_ID })).rejects.toBeInstanceOf(
            EssayCheckNotFoundError,
        );
    });
});
