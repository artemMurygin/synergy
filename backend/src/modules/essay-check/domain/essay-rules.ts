export interface EssayRules {
    /** Requirement №1: minimum word count. */
    readonly minWords: number;
    /** Below this count the comment recommends a larger volume. */
    readonly recommendedWords: number;
    /** K5: allowed errors = floor(wordCount * errorRate). */
    readonly errorRate: number;
}

export const EssayRules = {
    default: { minWords: 250, recommendedWords: 350, errorRate: 0.05 } as EssayRules,
};
