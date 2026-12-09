import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { millisColumn, toTimestampOrNull } from '../../../../database/postgres/sql-time';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { ResumeEvaluationRepositoryPort } from '../../domain/ports/resume-evaluation-repository.port';
import { ResumeEvaluation } from '../../domain/resume-evaluation';
import { ResumeVerdict } from '../../domain/resume-verdict';

const evaluationRow = z.object({
    screening_id: z.string(),
    resume_id: z.string(),
    resume_url: z.string(),
    decision: z.enum(['match', 'reject']),
    score: z.number().int(),
    summary: z.string(),
    unverifiable: z.array(z.string()),
    evaluated_at: z.number(),
    written_at: z.number().nullable(),
});

const COLUMNS = sql.fragment`
    screening_id, resume_id, resume_url, decision, score, summary, unverifiable,
    ${millisColumn('evaluated_at')}, ${millisColumn('written_at')}`;

function toEvaluation(raw: unknown): ResumeEvaluation {
    const row = evaluationRow.parse(raw);
    return ResumeEvaluation.restore({
        screeningId: row.screening_id,
        resumeId: row.resume_id,
        resumeUrl: row.resume_url,
        verdict: ResumeVerdict.create({
            decision: row.decision,
            score: row.score,
            summary: row.summary,
            unverifiable: row.unverifiable,
        }),
        evaluatedAt: new Date(row.evaluated_at),
        writtenAt: row.written_at === null ? null : new Date(row.written_at),
    });
}

@Injectable()
export class SlonikResumeEvaluationRepository extends ResumeEvaluationRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async evaluatedIds(screeningId: string, ids: string[]): Promise<Set<string>> {
        if (ids.length === 0) return new Set();
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT resume_id FROM recruiting_resume_evaluations
            WHERE screening_id = ${screeningId} AND resume_id = ANY(${sql.array(ids, 'text')})`);
        return new Set(rows.map((row) => z.object({ resume_id: z.string() }).parse(row).resume_id));
    }

    async insertMany(evaluations: ResumeEvaluation[]): Promise<void> {
        for (const item of evaluations) {
            await this.transactions.executor().query(sql.unsafe`
                INSERT INTO recruiting_resume_evaluations
                    (screening_id, resume_id, resume_url, decision, score, summary, unverifiable,
                     evaluated_at, written_at)
                VALUES (${item.screeningId}, ${item.resumeId}, ${item.resumeUrl},
                        ${item.verdict.decision}, ${item.verdict.score}, ${item.verdict.summary},
                        ${JSON.stringify(item.verdict.unverifiable)}::jsonb,
                        ${sql.timestamp(item.evaluatedAt)}, ${toTimestampOrNull(item.writtenAt)})
                ON CONFLICT (screening_id, resume_id) DO NOTHING`);
        }
    }

    async findUnwrittenMatches(screeningId: string): Promise<ResumeEvaluation[]> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_resume_evaluations
            WHERE screening_id = ${screeningId} AND decision = 'match' AND written_at IS NULL
            ORDER BY evaluated_at, resume_id`);
        return rows.map(toEvaluation);
    }

    async markWritten(screeningId: string, ids: string[], at: Date): Promise<void> {
        if (ids.length === 0) return;
        await this.transactions.executor().query(sql.unsafe`
            UPDATE recruiting_resume_evaluations SET written_at = ${sql.timestamp(at)}
            WHERE screening_id = ${screeningId} AND resume_id = ANY(${sql.array(ids, 'text')})`);
    }

    async findByResume(screeningId: string, resumeId: string): Promise<ResumeEvaluation | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_resume_evaluations
            WHERE screening_id = ${screeningId} AND resume_id = ${resumeId}`);
        return row === null ? null : toEvaluation(row);
    }

    async topWritten(screeningId: string, limit: number): Promise<ResumeEvaluation[]> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_resume_evaluations
            WHERE screening_id = ${screeningId} AND written_at IS NOT NULL
            ORDER BY score DESC, written_at, resume_id LIMIT ${limit}`);
        return rows.map(toEvaluation);
    }
}
