import { sql, type FragmentSqlToken } from 'slonik';

/**
 * Recursive CTE `tree (id, depth, path)`: the departments headed by the user and everything nested
 * in them. The path array stops the walk on a cycle in the data; maxDepth bounds the rest. Use it
 * as `WITH RECURSIVE ${headedSubtreeCte(...)}`; a department reached twice appears twice.
 */
export function headedSubtreeCte(userId: string, maxDepth: number): FragmentSqlToken {
    return sql.fragment`tree (id, depth, path) AS (
        SELECT d.id, 1, ARRAY[d.id]
        FROM auth_departments d
        WHERE d.head_user_id = ${userId}::uuid
        UNION ALL
        SELECT c.id, t.depth + 1, t.path || c.id
        FROM auth_departments c
        JOIN tree t ON c.parent_id = t.id
        WHERE t.depth < ${maxDepth} AND NOT c.id = ANY (t.path)
    )`;
}
