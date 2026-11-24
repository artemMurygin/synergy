import type { IndependenceChecker } from '../../domain/ports/independence-checker.port';
import type { IndependenceVerdict } from '../../domain/independence-verdict';
import type { RawGrading } from '../../domain/raw-grading';

/** Reads the independence judgement the grader already produced; makes no network calls. */
export class LlmIndependenceChecker implements IndependenceChecker {
    check(input: { text: string; grading: RawGrading }): Promise<IndependenceVerdict> {
        const { passed, comment } = input.grading.independence;
        return Promise.resolve({ passed, comment });
    }
}
