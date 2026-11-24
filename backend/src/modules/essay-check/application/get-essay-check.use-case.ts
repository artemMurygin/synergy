import { EssayCheckNotFoundError } from '../domain/errors';
import type { EssayCheckResult } from '../domain/essay-check-result';
import type { EssayCheckStatus } from '../domain/essay-check';
import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';
import { ESSAY_CHECK_FAILED_CODE } from './process-essay-check.use-case';

export interface EssayCheckView {
    readonly id: string;
    readonly status: EssayCheckStatus;
    readonly topic: string;
    readonly createdAt: string;
    readonly completedAt?: string;
    readonly result?: EssayCheckResult;
    readonly reportUrl?: string;
    readonly error?: { code: string; message: string };
}

export const ESSAY_CHECK_FAILED_MESSAGE = 'Не удалось проверить сочинение, попробуйте ещё раз';

export interface GetEssayCheckDeps {
    readonly repository: EssayCheckRepository;
    readonly staleMinutes: number;
    readonly now: () => Date;
}

export class GetEssayCheckUseCase {
    constructor(private readonly deps: GetEssayCheckDeps) {}

    async execute(input: { id: string }): Promise<EssayCheckView> {
        const check = await this.deps.repository.findById(input.id);
        if (!check) throw new EssayCheckNotFoundError();

        const base = {
            id: check.id,
            topic: check.topic.value,
            createdAt: check.createdAt.toISOString(),
        };
        const failedView = (completedAt: Date | null): EssayCheckView => ({
            ...base,
            status: 'failed',
            ...(completedAt ? { completedAt: completedAt.toISOString() } : {}),
            error: { code: ESSAY_CHECK_FAILED_CODE, message: ESSAY_CHECK_FAILED_MESSAGE },
        });

        if (check.isStale(this.deps.now(), this.deps.staleMinutes)) return failedView(null);
        if (check.status === 'failed') return failedView(check.completedAt);
        if (check.status === 'done' && check.result) {
            return {
                ...base,
                status: 'done',
                completedAt: check.completedAt?.toISOString(),
                result: check.result,
                reportUrl: `/essay-checks/${check.id}/report.pdf`,
            };
        }
        return { ...base, status: check.status };
    }
}
