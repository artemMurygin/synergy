import type { RawGrading } from '../raw-grading';

export interface EssayGrader {
    /** Throws EssayGradingFailedError on LLM failure or invalid answer. */
    grade(input: { topic: string; text: string }): Promise<RawGrading>;
}
