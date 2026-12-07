import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../../database/postgres/transaction-runner.port';
import {
    QualityScoreQueryPort,
    type QualityScoresForPeriod,
} from '../../../domain/ports/quality-score-query.port';

const scoreRow = z.object({
    is_total: z.boolean(),
    field_value: z.string().nullable(),
    percent: z.number().nullable(),
    calls: z.number().int().nonnegative(),
});

/**
 * Средний процент оценки звонков проекта за [from, to): общий и по значению field3 (отдел).
 * Один SQL с GROUPING SETS; учитываются только оценённые звонки (total_score задан, max_score > 0).
 */
@Injectable()
export class QualityScoreQuery extends QualityScoreQueryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async scoresForPeriod(
        projectId: string,
        from: Date,
        to: Date,
    ): Promise<QualityScoresForPeriod> {
        const result = await this.transactions.executor().any(sql.unsafe`
            SELECT GROUPING(btrim(field3)) = 1 AS is_total,
                   btrim(field3) AS field_value,
                   AVG(total_score / max_score * 100)::float8 AS percent,
                   COUNT(*)::int AS calls
            FROM vocal_ai_calls
            WHERE project_id = ${projectId}
              AND total_score IS NOT NULL
              AND max_score > 0
              AND call_created_at >= ${from.toISOString()}
              AND call_created_at < ${to.toISOString()}
            GROUP BY GROUPING SETS ((), (btrim(field3)))`);

        const rows = result.map((row) => scoreRow.parse(row));
        const total = rows.find((r) => r.is_total);
        const company =
            total === undefined || total.calls === 0 || total.percent === null
                ? null
                : { percent: total.percent, calls: total.calls };

        const departments = rows.flatMap((r) =>
            !r.is_total && r.field_value !== null && r.field_value !== '' && r.percent !== null
                ? [{ fieldValue: r.field_value, percent: r.percent, calls: r.calls }]
                : [],
        );
        return { company, departments };
    }
}
