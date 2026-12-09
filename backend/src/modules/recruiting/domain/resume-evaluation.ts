import { type ResumeVerdict } from './resume-verdict';

export interface ResumeEvaluationProps {
    screeningId: string;
    resumeId: string;
    resumeUrl: string;
    verdict: ResumeVerdict;
    writtenAt: Date | null;
    evaluatedAt: Date;
}

/** Итог оценки одного резюме в задаче; хранится отдельно от агрегата Screening. */
export class ResumeEvaluation {
    private constructor(private props: ResumeEvaluationProps) {}

    static create(input: Omit<ResumeEvaluationProps, 'writtenAt'>): ResumeEvaluation {
        return new ResumeEvaluation({ ...input, writtenAt: null });
    }

    static restore(props: ResumeEvaluationProps): ResumeEvaluation {
        return new ResumeEvaluation({ ...props });
    }

    get screeningId(): string {
        return this.props.screeningId;
    }

    get resumeId(): string {
        return this.props.resumeId;
    }

    get resumeUrl(): string {
        return this.props.resumeUrl;
    }

    get verdict(): ResumeVerdict {
        return this.props.verdict;
    }

    get writtenAt(): Date | null {
        return this.props.writtenAt;
    }

    get evaluatedAt(): Date {
        return this.props.evaluatedAt;
    }

    get isWritten(): boolean {
        return this.props.writtenAt !== null;
    }

    markWritten(at: Date): void {
        this.props = { ...this.props, writtenAt: at };
    }
}
