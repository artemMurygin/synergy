import { recordingLogger } from '../../transcription/application/test-doubles';
import { describe, expect, it } from 'vitest';
import { EssayGradingFailedError } from '../domain/errors';
import { EssayRules } from '../domain/essay-rules';
import { CHECK_ID, T0, doneCheck, failedCheck, queuedCheck } from './check-fixtures';
import { ProcessEssayCheckUseCase } from './process-essay-check.use-case';
import { FakeGrader, FakeIndependenceChecker, InMemoryEssayCheckRepository } from './test-doubles';

function setup(
    grader = new FakeGrader(),
    independence = new FakeIndependenceChecker(),
): {
    useCase: ProcessEssayCheckUseCase;
    repository: InMemoryEssayCheckRepository;
    grader: FakeGrader;
    independence: FakeIndependenceChecker;
    log: ReturnType<typeof recordingLogger>;
} {
    const repository = new InMemoryEssayCheckRepository();
    const log = recordingLogger();
    const useCase = new ProcessEssayCheckUseCase({
        repository,
        grader,
        independenceChecker: independence,
        rules: EssayRules.default,
        staleMinutes: 10,
        logger: log.logger,
        now: () => T0,
    });
    return { useCase, repository, grader, independence, log };
}

describe('ProcessEssayCheckUseCase', () => {
    it('grades, checks independence, evaluates and completes', async () => {
        const { useCase, repository, grader, independence } = setup();
        await repository.save(queuedCheck(300));
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: false });
        const check = repository.items.get(CHECK_ID);
        expect(check?.status).toBe('done');
        expect(check?.result?.verdict).toBe('Зачет');
        expect(grader.calls).toBe(1);
        expect(independence.calls).toBe(1);
    });

    it('does not call the grader for an essay shorter than minWords', async () => {
        const { useCase, repository, grader, independence } = setup();
        await repository.save(queuedCheck(100));
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: false });
        const check = repository.items.get(CHECK_ID);
        expect(check?.status).toBe('done');
        expect(check?.result?.verdict).toBe('Незачет');
        expect(check?.result?.requirements[1].verdict).toBe('Не проверялось');
        expect(grader.calls).toBe(0);
        expect(independence.calls).toBe(0);
    });

    it('rethrows a grader error when it is not the last attempt', async () => {
        const { useCase, repository } = setup(new FakeGrader(new EssayGradingFailedError()));
        await repository.save(queuedCheck(300));
        await expect(
            useCase.execute({ checkId: CHECK_ID, isLastAttempt: false }),
        ).rejects.toBeInstanceOf(EssayGradingFailedError);
        expect(repository.items.get(CHECK_ID)?.status).toBe('processing');
    });

    it('retry after a failed attempt continues from processing', async () => {
        const { useCase, repository } = setup();
        const check = queuedCheck(300);
        check.start(T0);
        await repository.save(check);
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: true });
        expect(repository.items.get(CHECK_ID)?.status).toBe('done');
    });

    it('fails with ESSAY_CHECK_FAILED on the last attempt without throwing', async () => {
        const { useCase, repository } = setup(new FakeGrader(new EssayGradingFailedError()));
        await repository.save(queuedCheck(300));
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: true });
        const check = repository.items.get(CHECK_ID);
        expect(check?.status).toBe('failed');
        expect(check?.errorCode).toBe('ESSAY_CHECK_FAILED');
    });

    it('logs an error with checkId and error name/code, without the essay text, on the last attempt', async () => {
        const { useCase, repository, log } = setup(new FakeGrader(new EssayGradingFailedError()));
        await repository.save(queuedCheck(300));
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: true });
        expect(log.error).toHaveBeenCalledWith(
            {
                checkId: CHECK_ID,
                err: { type: 'EssayGradingFailedError', code: 'ESSAY_GRADING_FAILED' },
            },
            'Essay check failed',
        );
        expect(log.dump()).not.toContain('слово слово');
    });

    it('does not call the LLM for a stale check and marks it failed', async () => {
        const { useCase, repository, grader } = setup();
        await repository.save(queuedCheck(300, new Date(T0.getTime() - 11 * 60_000)));
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: false });
        expect(repository.items.get(CHECK_ID)?.status).toBe('failed');
        expect(grader.calls).toBe(0);
    });

    it.each([
        ['done', doneCheck],
        ['failed', failedCheck],
    ])('does not reprocess a %s check', async (_name, make) => {
        const { useCase, repository, grader } = setup();
        const check = make();
        await repository.save(check);
        const before = check.status;
        await useCase.execute({ checkId: CHECK_ID, isLastAttempt: false });
        expect(repository.items.get(CHECK_ID)?.status).toBe(before);
        expect(grader.calls).toBe(0);
    });

    it('ignores a missing check', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({ checkId: CHECK_ID, isLastAttempt: false }),
        ).resolves.toBeUndefined();
    });
});
