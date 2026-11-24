import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';

export interface PurgeEssayChecksDeps {
    readonly repository: EssayCheckRepository;
    readonly staleMinutes: number;
}

export class PurgeEssayChecksUseCase {
    constructor(private readonly deps: PurgeEssayChecksDeps) {}

    async execute(input: { now: Date }): Promise<{ deleted: number; markedFailed: number }> {
        const deleted = await this.deps.repository.deleteExpired(input.now);
        const markedFailed = await this.deps.repository.failStale(
            input.now,
            this.deps.staleMinutes,
        );
        return { deleted, markedFailed };
    }
}
