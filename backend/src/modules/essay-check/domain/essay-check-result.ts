import { CRITERIA, CRITERION_KEYS } from './criteria';
import { InvalidEssayCheckResultError } from './errors';

export type Verdict = 'Зачет' | 'Незачет' | 'Не проверялось';
export type TotalVerdict = 'Зачет' | 'Незачет';

export interface EvaluationItem {
    readonly name: string;
    readonly description: string;
    readonly comment: string;
    readonly verdict: Verdict;
}

export interface EssayCheckResult {
    readonly verdict: TotalVerdict;
    readonly wordCount: number;
    readonly summary: string;
    readonly requirements: readonly EvaluationItem[];
    readonly criteria: readonly EvaluationItem[];
    readonly recommendations: readonly string[];
}

const REQUIREMENTS = [
    { name: 'Требование №1', description: 'Объём' },
    { name: 'Требование №2', description: 'Самостоятельность' },
] as const;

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
        if (input.requirements.length !== REQUIREMENTS.length) {
            fail(`Expected ${String(REQUIREMENTS.length)} requirements`);
        }
        input.requirements.forEach((req, i) => {
            const expected = REQUIREMENTS[i];
            if (req.name !== expected.name || req.description !== expected.description) {
                fail(
                    `Requirement ${String(i + 1)} must be «${expected.name}» / «${expected.description}»`,
                );
            }
            if (req.verdict === 'Не проверялось' && i !== 1) {
                fail('Only requirement №2 may be «Не проверялось»');
            }
        });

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
            if (crit.verdict === 'Не проверялось') {
                fail('Criteria cannot be «Не проверялось»');
            }
        });

        if (input.recommendations.length > MAX_RECOMMENDATIONS) {
            fail(`At most ${String(MAX_RECOMMENDATIONS)} recommendations`);
        }

        return {
            verdict: input.verdict,
            wordCount: input.wordCount,
            summary: input.summary,
            requirements: input.requirements.map(item),
            criteria: input.criteria.map(item),
            recommendations: [...input.recommendations],
        };
    },
};
