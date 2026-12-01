import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { HierarchyQuery } from '../domain/ports/hierarchy-query.port';
import { headedSubtreeCte } from './department-subtree.sql';

export const MAX_SUBORDINATES = 5000;

const idRow = z.object({ id: z.string() });

@Injectable()
export class SlonikHierarchyQuery extends HierarchyQuery {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async subordinatesOf(userId: string, maxDepth: number): Promise<string[]> {
        // Subordinates = profiles of the subtree of every department headed by the user. The path
        // array stops the walk on a cycle in the data; the depth cap bounds the rest.
        const rows = await this.tx.executor().any(sql.unsafe`
            WITH RECURSIVE ${headedSubtreeCte(userId, maxDepth)}
            SELECT DISTINCT p.user_id::text AS id
            FROM auth_user_profiles p
            JOIN tree t ON p.department_id = t.id
            WHERE p.user_id <> ${userId}::uuid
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
}
