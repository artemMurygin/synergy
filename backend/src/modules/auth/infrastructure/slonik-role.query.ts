import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import type { AccessRole } from '../domain/access/access-role';
import { RoleQuery, type RoleWithAssignments } from '../domain/ports/role-query.port';
import { hydrateRoles, ROLE_COLUMNS } from './slonik-role.mapping';

const countRow = z.object({ id: z.string(), assignment_count: z.number() });

@Injectable()
export class SlonikRoleQuery extends RoleQuery {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async list(): Promise<RoleWithAssignments[]> {
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT ${ROLE_COLUMNS} FROM auth_roles r ORDER BY r.name_key`);
        const roles = await hydrateRoles(executor, rows);
        const counts = await executor.any(sql.unsafe`
            SELECT role_id AS id, count(*)::int AS assignment_count
            FROM auth_user_roles GROUP BY role_id`);
        const countById = new Map(
            counts.map((raw) => {
                const row = countRow.parse(raw);
                return [row.id, row.assignment_count] as const;
            }),
        );
        return roles.map((role) => ({ role, assignmentCount: countById.get(role.id) ?? 0 }));
    }

    async countAssignments(roleId: string): Promise<number> {
        const count = await this.tx.executor().oneFirst(sql.unsafe`
            SELECT count(*)::int FROM auth_user_roles WHERE role_id = ${roleId}`);
        return z.number().parse(count);
    }

    async findForUser(userId: string): Promise<AccessRole[]> {
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT ${ROLE_COLUMNS} FROM auth_roles r
            JOIN auth_user_roles ur ON ur.role_id = r.id
            WHERE ur.user_id = ${userId}
            ORDER BY r.name_key`);
        return hydrateRoles(executor, rows);
    }
}
