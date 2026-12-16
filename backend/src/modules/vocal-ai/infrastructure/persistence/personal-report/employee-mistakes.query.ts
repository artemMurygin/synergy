import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../../database/postgres/transaction-runner.port';
import {
    EmployeeMistakesQueryPort,
    type EmployeeMistakeRow,
} from '../../../domain/ports/employee-mistakes-query.port';
import type { TimeRange } from '../../../domain/ports/employee-score-query.port';

const mistakeRow = z.object({
    employee_key: z.string(),
    metric_id: z.string(),
    title: z.string(),
    count: z.number().int().positive(),
    reasons: z.array(z.string()),
});

/**
 * Проваленные критерии основной группы по сотрудникам за сутки: оценённые звонки (итог группы с максимумом > 0),
 * критерий не исключение и набрал меньше максимума. Частота — число разных звонков; пояснения —
 * непустые `reason` самых свежих звонков, обрезанные до reasonMaxChars.
 */
@Injectable()
export class EmployeeMistakesQuery extends EmployeeMistakesQueryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async mistakesForDay(
        projectId: string,
        groupId: string,
        emails: readonly string[],
        day: TimeRange,
        maxReasons: number,
        reasonMaxChars: number,
    ): Promise<EmployeeMistakeRow[]> {
        if (emails.length === 0) return [];
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT lower(btrim(c.manager_external_id)) AS employee_key,
                   ms.metric_id::text AS metric_id,
                   m.title AS title,
                   COUNT(DISTINCT c.call_id)::int AS count,
                   COALESCE(
                       (ARRAY_AGG(
                            left(btrim(ms.reason), ${reasonMaxChars})
                            ORDER BY c.call_created_at DESC, c.call_id DESC
                        ) FILTER (WHERE btrim(ms.reason) <> ''))[1:${maxReasons}],
                       '{}'::text[]
                   ) AS reasons
            FROM vocal_ai_calls c
            JOIN vocal_ai_call_group_scores gs
              ON gs.call_id = c.call_id AND gs.group_id = ${groupId}::bigint AND gs.score_sum_max > 0
            JOIN vocal_ai_call_metric_scores ms ON ms.call_id = c.call_id
            JOIN vocal_ai_metrics m ON m.metric_id = ms.metric_id
            WHERE c.project_id = ${projectId}
              AND c.call_created_at >= ${day.from.toISOString()}
              AND c.call_created_at < ${day.to.toISOString()}
              AND lower(btrim(c.manager_external_id)) = ANY(${sql.array([...emails], 'text')})
              AND ms.metric_group_id = ${groupId}::bigint
              AND NOT ms.is_exception
              AND ms.score_value < ms.max_score
            GROUP BY lower(btrim(c.manager_external_id)), ms.metric_id, m.title`);
        return rows.map((r) => {
            const row = mistakeRow.parse(r);
            return {
                employeeKey: row.employee_key,
                metricId: row.metric_id,
                title: row.title,
                count: row.count,
                reasons: row.reasons,
            };
        });
    }
}
