import { type ResumeEvaluation } from '../resume-evaluation';

export abstract class ResumeEvaluationRepositoryPort {
    /** Подмножество ids, уже оценённых в задаче. */
    abstract evaluatedIds(screeningId: string, ids: string[]): Promise<Set<string>>;
    /** Уникальность (screeningId, resumeId): повторная вставка игнорируется. */
    abstract insertMany(evaluations: ResumeEvaluation[]): Promise<void>;
    /** Подошедшие, но ещё не отмеченные записанными, в порядке оценки. */
    abstract findUnwrittenMatches(screeningId: string): Promise<ResumeEvaluation[]>;
    abstract markWritten(screeningId: string, ids: string[], at: Date): Promise<void>;
    abstract findByResume(screeningId: string, resumeId: string): Promise<ResumeEvaluation | null>;
    /** Записанные резюме с наибольшим баллом. */
    abstract topWritten(screeningId: string, limit: number): Promise<ResumeEvaluation[]>;
}
