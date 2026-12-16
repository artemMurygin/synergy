import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../../database/postgres/transaction-runner.port';
import {
    EmployeeScoreQueryPort,
    type EmployeeScoreRow,
    type TimeRange,
} from '../../../domain/ports/employee-score-query.port';

const scoreRow = z.object({
    employee_key: z.string(),
    percent: z.number(),
    calls_period: z.number().int().nonnegative(),
    calls_day: z.number().int().nonnegative(),
});

/**
 * Оценка сотрудников по email: средний процент основной группы (score_sum / score_sum_max, без округления)
 * по звонкам проекта за [period.from, period.to), число звонков за период и за сутки. Один проход.
 * Звонки без итога группы или с нулевым максимумом не учитываются; сотрудник без звонков не возвращается.
 */
@Injectable()
export class EmployeeScoreQuery extends EmployeeScoreQueryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async scoresForPeriod(
        projectId: string,
        groupId: string,
        emails: readonly string[],
        period: TimeRange,
        day: TimeRange,
    ): Promise<EmployeeScoreRow[]> {
        if (emails.length === 0) return [];
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT lower(btrim(c.manager_external_id)) AS employee_key,
                   AVG(gs.score_sum / gs.score_sum_max * 100)::float8 AS percent,
                   COUNT(*)::int AS calls_period,
                   (COUNT(*) FILTER (
                       WHERE c.call_created_at >= ${day.from.toISOString()}
                         AND c.call_created_at < ${day.to.toISOString()}
                   ))::int AS calls_day
            FROM vocal_ai_calls c
            JOIN vocal_ai_call_group_scores gs
              ON gs.call_id = c.call_id AND gs.group_id = ${groupId}::bigint
            WHERE c.project_id = ${projectId}
              AND gs.score_sum_max > 0
              AND c.call_created_at >= ${period.from.toISOString()}
              AND c.call_created_at < ${period.to.toISOString()}
              AND lower(btrim(c.manager_external_id)) = ANY(${sql.array([...emails], 'text')})
            GROUP BY lower(btrim(c.manager_external_id))`);
        return rows.map((r) => {
            const row = scoreRow.parse(r);
            return {
                employeeKey: row.employee_key,
                percent: row.percent,
                callsPeriod: row.calls_period,
                callsDay: row.calls_day,
            };
        });
    }
}
