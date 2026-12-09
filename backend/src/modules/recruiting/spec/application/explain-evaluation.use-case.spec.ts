import { describe, expect, it } from 'vitest';
import { ExplainEvaluationUseCase } from '../../application/explain-evaluation.use-case';
import { type RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { ResumeNotEvaluatedError, ScreeningNotFoundError } from '../../domain/errors';
import { ResumeEvaluation } from '../../domain/resume-evaluation';
import { ResumeVerdict } from '../../domain/resume-verdict';
import {
    InMemoryResumeEvaluationRepository,
    InMemoryScreeningRepository,
} from '../support/in-memory-ports';
import { type GuardStub, makeGuard, makeScreening } from '../support/screening-fixtures';

interface Ctx {
    guard: GuardStub;
    useCase: ExplainEvaluationUseCase;
    evaluation: ResumeEvaluation;
}

async function build(deny: Error | null = null): Promise<Ctx> {
    const screenings = new InMemoryScreeningRepository();
    const evaluations = new InMemoryResumeEvaluationRepository();
    const guard = makeGuard(deny);
    const useCase = new ExplainEvaluationUseCase(
        guard as unknown as RecruitingPermissionGuard,
        screenings,
        evaluations,
    );
    await screenings.insert(makeScreening());
    const evaluation = ResumeEvaluation.create({
        screeningId: 's1',
        resumeId: 'abc123',
        resumeUrl: 'https://hh.ru/resume/abc123',
        verdict: ResumeVerdict.create({
            decision: 'reject',
            score: 3,
            summary: 'Нет опыта ВЭД.',
            unverifiable: [],
        }),
        evaluatedAt: new Date(),
    });
    await evaluations.insertMany([evaluation]);
    return { guard, useCase, evaluation };
}

describe('ExplainEvaluationUseCase', () => {
    it('находит результат по ссылке на резюме', async () => {
        const { useCase, evaluation } = await build();
        const result = await useCase.execute({
            userId: 'u1',
            resumeUrlOrId: 'https://hh.ru/resume/abc123?query=x',
        });
        expect(result.verdict).toBe(evaluation.verdict);
        expect(result.written).toBe(false);
    });

    it('находит результат по id резюме и по номеру задачи, written отражает запись', async () => {
        const { useCase, evaluation } = await build();
        evaluation.markWritten(new Date());
        const result = await useCase.execute({ userId: 'u1', number: 42, resumeUrlOrId: 'abc123' });
        expect(result).toEqual({ verdict: evaluation.verdict, written: true });
    });

    it('неоценённое резюме -> ResumeNotEvaluatedError', async () => {
        const { useCase } = await build();
        await expect(
            useCase.execute({ userId: 'u1', resumeUrlOrId: 'https://hh.ru/resume/zzz' }),
        ).rejects.toBeInstanceOf(ResumeNotEvaluatedError);
    });

    it('чужая задача -> ScreeningNotFoundError', async () => {
        const { useCase } = await build();
        await expect(
            useCase.execute({ userId: 'u2', number: 42, resumeUrlOrId: 'abc123' }),
        ).rejects.toBeInstanceOf(ScreeningNotFoundError);
    });

    it('сначала проверяет право', async () => {
        const denied = new Error('denied');
        const { useCase, guard } = await build(denied);
        await expect(useCase.execute({ userId: 'u1', resumeUrlOrId: 'abc123' })).rejects.toBe(
            denied,
        );
        expect(guard.calls).toEqual(['u1']);
    });
});
