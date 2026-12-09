import { Injectable } from '@nestjs/common';
import { SUMMARY_TOP_LIMIT } from '../domain/format-screening-summary';
import { ClockPort } from '../domain/ports/clock.port';
import { ResumeEvaluationRepositoryPort } from '../domain/ports/resume-evaluation-repository.port';
import { ScreeningNotifierPort } from '../domain/ports/screening-notifier.port';
import { ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';
import { findOwnedScreening, type ScreeningView, toScreeningView } from './screening-view';

export interface CancelScreeningInput {
    userId: string;
    number?: number;
}

@Injectable()
export class CancelScreeningUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly screenings: ScreeningRepositoryPort,
        private readonly evaluations: ResumeEvaluationRepositoryPort,
        private readonly notifier: ScreeningNotifierPort,
        private readonly clock: ClockPort,
    ) {}

    /**
     * queued отменяется сразу, running - флагом (после текущей страницы).
     * @throws ScreeningNotFoundError, ScreeningAlreadyFinishedError
     */
    async execute(input: CancelScreeningInput): Promise<ScreeningView> {
        await this.guard.ensureCanScreen(input.userId);
        const screening = await findOwnedScreening(this.screenings, input.userId, input.number);

        const outcome = screening.requestCancel(this.clock.now());
        await this.screenings.save(screening);
        if (outcome === 'cancelled_now') {
            const top = await this.evaluations.topWritten(screening.id, SUMMARY_TOP_LIMIT);
            await this.notifier.finished(screening, top);
        }
        return toScreeningView(screening);
    }
}
