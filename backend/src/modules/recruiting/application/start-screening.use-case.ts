import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Screening } from '../domain/screening';
import { ScreeningPlan, type ScreeningPlanInput } from '../domain/screening-plan';
import { ClockPort } from '../domain/ports/clock.port';
import { ScreeningQueuePort } from '../domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { ActiveScreeningExistsError } from './errors';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';

export interface StartScreeningInput {
    userId: string;
    sessionId: string;
    plan: ScreeningPlanInput;
}

export interface StartScreeningResult {
    screeningId: string;
    number: number;
}

@Injectable()
export class StartScreeningUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly screenings: ScreeningRepositoryPort,
        private readonly queue: ScreeningQueuePort,
        private readonly clock: ClockPort,
    ) {}

    async execute(input: StartScreeningInput): Promise<StartScreeningResult> {
        await this.guard.ensureCanScreen(input.userId);
        const active = await this.screenings.findActiveOwned(input.userId);
        if (active !== null) throw new ActiveScreeningExistsError(active.number);
        const plan = ScreeningPlan.create(input.plan);

        const screening = Screening.create({
            id: randomUUID(),
            number: await this.screenings.nextNumber(),
            ownerId: input.userId,
            sessionId: input.sessionId,
            plan,
            now: this.clock.now(),
        });
        await this.screenings.insert(screening);
        await this.queue.enqueueStep(screening.id);
        return { screeningId: screening.id, number: screening.number };
    }
}
