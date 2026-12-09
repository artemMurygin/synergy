import { Injectable } from '@nestjs/common';
import { ResumeNotEvaluatedError } from '../domain/errors';
import { ResumeEvaluationRepositoryPort } from '../domain/ports/resume-evaluation-repository.port';
import { ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { type ResumeVerdict } from '../domain/resume-verdict';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';
import { findOwnedScreening } from './screening-view';

export interface ExplainEvaluationInput {
    userId: string;
    number?: number;
    resumeUrlOrId: string;
}

export interface ExplainEvaluationResult {
    verdict: ResumeVerdict;
    written: boolean;
}

const RESUME_ID_PATTERN = /\/resume\/([0-9a-z]+)/i;

@Injectable()
export class ExplainEvaluationUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly screenings: ScreeningRepositoryPort,
        private readonly evaluations: ResumeEvaluationRepositoryPort,
    ) {}

    /** @throws ScreeningNotFoundError, ResumeNotEvaluatedError */
    async execute(input: ExplainEvaluationInput): Promise<ExplainEvaluationResult> {
        await this.guard.ensureCanScreen(input.userId);
        const screening = await findOwnedScreening(this.screenings, input.userId, input.number);

        const resumeId = extractResumeId(input.resumeUrlOrId);
        const evaluation = await this.evaluations.findByResume(screening.id, resumeId);
        if (!evaluation) throw new ResumeNotEvaluatedError(input.resumeUrlOrId);
        return { verdict: evaluation.verdict, written: evaluation.isWritten };
    }
}

function extractResumeId(ref: string): string {
    const trimmed = ref.trim();
    return RESUME_ID_PATTERN.exec(trimmed)?.[1] ?? trimmed;
}
