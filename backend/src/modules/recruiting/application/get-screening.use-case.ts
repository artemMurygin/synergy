import { Injectable } from '@nestjs/common';
import { ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';
import { findOwnedScreening, type ScreeningView, toScreeningView } from './screening-view';

export interface GetScreeningInput {
    userId: string;
    number?: number;
}

@Injectable()
export class GetScreeningUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly screenings: ScreeningRepositoryPort,
    ) {}

    /** Без номера - последняя задача пользователя. @throws ScreeningNotFoundError */
    async execute(input: GetScreeningInput): Promise<ScreeningView> {
        await this.guard.ensureCanScreen(input.userId);
        return toScreeningView(
            await findOwnedScreening(this.screenings, input.userId, input.number),
        );
    }
}
