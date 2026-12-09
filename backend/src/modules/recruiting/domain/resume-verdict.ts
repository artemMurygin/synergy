import { InvalidResumeVerdictError } from './errors';

export const SCORE_MIN = 0;
export const SCORE_MAX = 10;
export const SUMMARY_MAX_LENGTH = 500;
export const UNVERIFIABLE_PREFIX = 'Не видно в выдаче: ';

export type ResumeDecision = 'match' | 'reject';

export interface ResumeVerdictInput {
    decision: ResumeDecision;
    score: number;
    summary: string;
    unverifiable: string[];
}

export class ResumeVerdict {
    private constructor(
        readonly decision: ResumeDecision,
        readonly score: number,
        readonly summary: string,
        readonly unverifiable: readonly string[],
    ) {}

    static create(input: ResumeVerdictInput): ResumeVerdict {
        if (!Number.isInteger(input.score) || input.score < SCORE_MIN || input.score > SCORE_MAX) {
            throw new InvalidResumeVerdictError(
                `Балл должен быть целым от ${String(SCORE_MIN)} до ${String(SCORE_MAX)}`,
            );
        }
        if (input.summary.length > SUMMARY_MAX_LENGTH) {
            throw new InvalidResumeVerdictError(
                `Саммари длиннее ${String(SUMMARY_MAX_LENGTH)} символов`,
            );
        }
        return new ResumeVerdict(
            input.decision,
            input.score,
            input.summary,
            Object.freeze([...input.unverifiable]),
        );
    }

    toSheetSummary(): string {
        if (this.unverifiable.length === 0) return this.summary;
        return `${this.summary}\n${UNVERIFIABLE_PREFIX}${this.unverifiable.join(', ')}`;
    }
}
