import { CRITERIA, CRITERION_KEYS } from './criteria';
import { InvalidEssayCheckResultError } from './errors';

export type Verdict = 'Зачет' | 'Незачет';

export interface EvaluationItem {
    readonly name: string;
    readonly description: string;
    readonly comment: string;
    readonly verdict: Verdict;
}

export interface EssayCheckResult {
    readonly verdict: Verdict;
    readonly wordCount: number;
    readonly summary: string;
    readonly requirement: EvaluationItem;
    readonly criteria: readonly EvaluationItem[];
    readonly recommendations: readonly string[];
}

export const REQUIREMENT = { name: 'Требование', description: 'Объём' } as const;

const MAX_RECOMMENDATIONS = 5;

function item(source: EvaluationItem): EvaluationItem {
    return {
        name: source.name,
        description: source.description,
        comment: source.comment,
        verdict: source.verdict,
    };
}

function fail(message: string): never {
    throw new InvalidEssayCheckResultError(message);
}

export const EssayCheckResult = {
    create(input: EssayCheckResult): EssayCheckResult {
        if (
            input.requirement.name !== REQUIREMENT.name ||
            input.requirement.description !== REQUIREMENT.description
        ) {
            fail(`Requirement must be «${REQUIREMENT.name}» / «${REQUIREMENT.description}»`);
        }

        if (input.criteria.length !== CRITERION_KEYS.length) {
            fail(`Expected ${String(CRITERION_KEYS.length)} criteria`);
        }
        input.criteria.forEach((crit, i) => {
            const expected = CRITERIA[CRITERION_KEYS[i]];
            if (crit.name !== expected.name || crit.description !== expected.description) {
                fail(
                    `Criterion ${String(i + 1)} must be ${expected.name} «${expected.description}»`,
                );
            }
        });

        if (input.recommendations.length > MAX_RECOMMENDATIONS) {
            fail(`At most ${String(MAX_RECOMMENDATIONS)} recommendations`);
        }

        return {
            verdict: input.verdict,
            wordCount: input.wordCount,
            summary: input.summary,
            requirement: item(input.requirement),
            criteria: input.criteria.map(item),
            recommendations: [...input.recommendations],
        };
    },
};
