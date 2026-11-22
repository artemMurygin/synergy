import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import type { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { CallFilterSqlBuilder } from './call-filter-sql';

const PROJECT_ROW = z.object({ project_id: z.string(), title: z.string() });

/**
 * Проекты набора звонков, чьё правило проблемного звонка формула не поддерживает: не
 * `SCORE_BELOW` + `PERCENT` или порог не задан. Для них признак проблемного звонка = NULL,
 * и ответ агрегации перечисляет такие проекты отдельно.
 */
export async function unsupportedProblemRuleProjects(
    connection: CommonQueryMethods,
    filter: CallFilter,
): Promise<{ projectId: string; title: string }[]> {
    const { fragment } = CallFilterSqlBuilder.build(filter);
    const rows = await connection.any(sql.type(PROJECT_ROW)`
        SELECT p.project_id, p.title
        FROM vocal_ai_projects p
        WHERE p.project_id IN (SELECT DISTINCT c.project_id FROM vocal_ai_calls c ${fragment})
          AND NOT (
              p.problem_call_mode = 'SCORE_BELOW'
              AND p.problem_call_unit = 'PERCENT'
              AND p.problem_call_threshold IS NOT NULL
          )
        ORDER BY p.project_id COLLATE "C"
    `);
    return rows.map((r) => ({ projectId: r.project_id, title: r.title }));
}
