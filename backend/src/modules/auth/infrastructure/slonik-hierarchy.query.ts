import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { HierarchyQuery } from '../domain/ports/hierarchy-query.port';

export const MAX_SUBORDINATES = 5000;
/** Upper bound of the upward walk: deeper chains are cut, a real org chart is far shallower. */
const MAX_CHAIN_DEPTH = 100;

const idRow = z.object({ id: z.string() });

@Injectable()
export class SlonikHierarchyQuery extends HierarchyQuery {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async subordinatesOf(userId: string, maxDepth: number): Promise<string[]> {
        // The path array stops the walk on a cycle in the data; the depth cap bounds the rest.
        const rows = await this.tx.executor().any(sql.unsafe`
            WITH RECURSIVE tree (id, depth, path) AS (
                SELECT p.user_id, 1, ARRAY[${userId}::uuid, p.user_id]
                FROM auth_user_profiles p
                WHERE p.manager_id = ${userId}::uuid AND p.user_id <> ${userId}::uuid
                UNION ALL
                SELECT p.user_id, t.depth + 1, t.path || p.user_id
                FROM auth_user_profiles p
                JOIN tree t ON p.manager_id = t.id
                WHERE t.depth < ${maxDepth} AND NOT p.user_id = ANY (t.path)
            )
            SELECT DISTINCT id::text AS id FROM tree
            LIMIT ${MAX_SUBORDINATES}`);
        return rows.map((row) => idRow.parse(row).id);
    }

    async departmentMembers(userId: string): Promise<string[]> {
        const rows = await this.tx.executor().any(sql.unsafe`
            SELECT m.user_id::text AS id
            FROM auth_user_profiles me
            JOIN auth_user_profiles m ON m.department_id = me.department_id
            JOIN auth_users u ON u.id = m.user_id AND u.is_active
            WHERE me.user_id = ${userId}::uuid AND me.department_id IS NOT NULL
              AND m.user_id <> me.user_id
            ORDER BY m.user_id`);
        return rows.map((row) => idRow.parse(row).id);
    }

    async managerChain(userId: string): Promise<string[]> {
        const rows = await this.tx.executor().any(sql.unsafe`
            WITH RECURSIVE chain (id, depth, path) AS (
                SELECT p.manager_id, 1, ARRAY[${userId}::uuid, p.manager_id]
                FROM auth_user_profiles p
                WHERE p.user_id = ${userId}::uuid AND p.manager_id IS NOT NULL
                  AND p.manager_id <> ${userId}::uuid
                UNION ALL
                SELECT p.manager_id, c.depth + 1, c.path || p.manager_id
                FROM auth_user_profiles p
                JOIN chain c ON p.user_id = c.id
                WHERE c.depth < ${MAX_CHAIN_DEPTH} AND p.manager_id IS NOT NULL
                  AND NOT p.manager_id = ANY (c.path)
            )
            SELECT id::text AS id FROM chain ORDER BY depth`);
        return rows.map((row) => idRow.parse(row).id);
    }
}
