import { InvalidDocumentSpecError } from '../errors';
import type { DocumentIssue } from './document-issue';

export const DESIGN_CRITERIA = [
    'hierarchy',
    'readability',
    'spacing',
    'consistency',
    'expressiveness',
    'fitness',
] as const;

export type DesignCriterion = (typeof DESIGN_CRITERIA)[number];

export const DESIGN_CRITERION_LABEL: Record<DesignCriterion, string> = {
    hierarchy: 'иерархия',
    readability: 'читаемость',
    spacing: 'отступы и ритм',
    consistency: 'единообразие',
    expressiveness: 'выразительность',
    fitness: 'соответствие задаче',
};

export const MIN_DESIGN_SCORE = 1;
export const MAX_DESIGN_SCORE = 5;

/** Оценка оформления: баллы 1..5 по шести критериям и рекомендации с номерами страниц. */
export class DesignAssessment {
    private constructor(
        readonly scores: Readonly<Record<DesignCriterion, number>>,
        readonly recommendations: readonly DocumentIssue[],
    ) {}

    static of(input: {
        scores: Record<DesignCriterion, number>;
        recommendations: readonly DocumentIssue[];
    }): DesignAssessment {
        const scores = {} as Record<DesignCriterion, number>;
        for (const criterion of DESIGN_CRITERIA) {
            const value = input.scores[criterion] as number | undefined;
            if (
                value === undefined ||
                !Number.isInteger(value) ||
                value < MIN_DESIGN_SCORE ||
                value > MAX_DESIGN_SCORE
            ) {
                throw new InvalidDocumentSpecError(
                    `Оценка «${criterion}» должна быть целым числом от ${String(MIN_DESIGN_SCORE)} до ${String(MAX_DESIGN_SCORE)}`,
                );
            }
            scores[criterion] = value;
        }
        return new DesignAssessment(scores, [...input.recommendations]);
    }

    /** Итоговая оценка — минимум по критериям. */
    get overall(): number {
        return Math.min(...DESIGN_CRITERIA.map((c) => this.scores[c]));
    }

    isBelow(threshold: number): boolean {
        return this.overall < threshold;
    }
}
