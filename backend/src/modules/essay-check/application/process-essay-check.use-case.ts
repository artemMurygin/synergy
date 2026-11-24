import type { PinoLogger } from 'nestjs-pino';
import type { EssayCheckResult } from '../domain/essay-check-result';
import { EssayEvaluation } from '../domain/essay-evaluation';
import type { EssayRules } from '../domain/essay-rules';
import type { EssayText } from '../domain/essay-text';
import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';
import type { EssayGrader } from '../domain/ports/essay-grader.port';
import type { IndependenceChecker } from '../domain/ports/independence-checker.port';

export const ESSAY_CHECK_FAILED_CODE = 'ESSAY_CHECK_FAILED';

export interface ProcessEssayCheckDeps {
    readonly repository: EssayCheckRepository;
    readonly grader: EssayGrader;
    readonly independenceChecker: IndependenceChecker;
    readonly rules: EssayRules;
    readonly staleMinutes: number;
    readonly logger: PinoLogger;
    readonly now: () => Date;
}

export class ProcessEssayCheckUseCase {
    constructor(private readonly deps: ProcessEssayCheckDeps) {
        this.deps.logger.setContext(ProcessEssayCheckUseCase.name);
    }

    /** Throws on a failed non-last attempt so the queue retries; on the last one marks the check failed. */
    async execute(input: { checkId: string; isLastAttempt: boolean }): Promise<void> {
        const { repository, rules, now, logger } = this.deps;
        const check = await repository.findById(input.checkId);
        if (!check || check.status === 'done' || check.status === 'failed') return;

        // Already reported to the client as failed (GET computes it): do not spend an LLM call.
        if (check.isStale(now(), this.deps.staleMinutes)) {
            check.fail(ESSAY_CHECK_FAILED_CODE, now());
            await repository.update(check);
            logger.warn({ checkId: input.checkId }, 'Stale essay check skipped');
            return;
        }

        // A retry finds the check already in `processing`.
        if (check.status === 'queued') {
            check.start(now());
            await repository.update(check);
        }

        try {
            const { essay } = check;
            const result =
                essay.wordCount < rules.minWords
                    ? EssayEvaluation.evaluateTooShort(essay, rules)
                    : await this.gradeAndEvaluate(check.topic.value, essay);
            check.complete(result, now());
            await repository.update(check);
        } catch (error) {
            // The error carries only name and code: never the essay text.
            const err = {
                type: error instanceof Error ? error.name : 'unknown',
                code: (error as { code?: unknown } | null)?.code,
            };
            if (!input.isLastAttempt) {
                logger.warn({ checkId: input.checkId, err }, 'Essay check attempt failed');
                throw error;
            }
            logger.error({ checkId: input.checkId, err }, 'Essay check failed');
            check.fail(ESSAY_CHECK_FAILED_CODE, now());
            await repository.update(check);
        }
    }

    private async gradeAndEvaluate(topic: string, essay: EssayText): Promise<EssayCheckResult> {
        const grading = await this.deps.grader.grade({ topic, text: essay.value });
        const independence = await this.deps.independenceChecker.check({
            text: essay.value,
            grading,
        });
        return EssayEvaluation.evaluate({ essay, grading, independence, rules: this.deps.rules });
    }
}
