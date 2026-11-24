import type { IndependenceVerdict } from '../independence-verdict';
import type { RawGrading } from '../raw-grading';

export interface IndependenceChecker {
    check(input: { text: string; grading: RawGrading }): Promise<IndependenceVerdict>;
}
