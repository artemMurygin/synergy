import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { formatFullName } from '../../../shared/people/full-name';
import { PasswordResetRequestStatus } from '../domain/password-reset-request-status';
import type { PasswordResetRequestView } from '../domain/password-reset-request-view';
import { PasswordResetRequestQueryPort } from '../domain/ports/password-reset-request-query.port';

const viewRow = z.object({
    id: z.string(),
    status: z.string(),
    comment: z.string().nullable(),
    created_at: z.number(),
    last_requested_at: z.number(),
    closed_at: z.number().nullable(),
    user_id: z.string(),
    login: z.string(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
    department_id: z.string().nullable(),
    department_name: z.string().nullable(),
});

const SELECT = sql.fragment`
    SELECT r.id, r.status, r.comment,
           (extract(epoch FROM r.created_at) * 1000)::float8 AS created_at,
           (extract(epoch FROM r.last_requested_at) * 1000)::float8 AS last_requested_at,
           (extract(epoch FROM r.closed_at) * 1000)::float8 AS closed_at,
           u.id AS user_id, u.login,
           p.last_name, p.first_name, p.middle_name,
           p.department_id, d.name AS department_name
    FROM auth_password_reset_requests r
    JOIN auth_users u ON u.id = r.user_id
    LEFT JOIN auth_user_profiles p ON p.user_id = u.id
    LEFT JOIN auth_departments d ON d.id = p.department_id`;

function toView(raw: unknown): PasswordResetRequestView {
    const row = viewRow.parse(raw);
    return {
        id: row.id,
        status: PasswordResetRequestStatus.of(row.status),
        employee: {
            id: row.user_id,
            login: row.login,
            fullName: formatFullName(
                { lastName: row.last_name, firstName: row.first_name, middleName: row.middle_name },
                row.login,
            ),
            department:
                row.department_id === null
                    ? null
                    : { id: row.department_id, name: row.department_name ?? '' },
        },
        comment: row.comment,
        createdAt: new Date(row.created_at),
        lastRequestedAt: new Date(row.last_requested_at),
        closedAt: row.closed_at === null ? null : new Date(row.closed_at),
    };
}

@Injectable()
export class PasswordResetRequestQuery extends PasswordResetRequestQueryPort {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async listOpen(filter: {
        limit: number;
        offset: number;
        employeeId?: string;
    }): Promise<{ items: PasswordResetRequestView[]; total: number }> {
        const conditions = [sql.fragment`r.status = 'open'`];
        if (filter.employeeId !== undefined) {
            conditions.push(sql.fragment`r.user_id = ${filter.employeeId}`);
        }
        const where = sql.fragment`WHERE ${sql.join(conditions, sql.fragment` AND `)}`;
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            ${SELECT} ${where}
            ORDER BY r.created_at, r.id
            LIMIT ${filter.limit} OFFSET ${filter.offset}`);
        const total = await executor.oneFirst(sql.unsafe`
            SELECT count(*)::int FROM auth_password_reset_requests r ${where}`);
        return { items: rows.map(toView), total: z.number().parse(total) };
    }

    async findById(id: string): Promise<PasswordResetRequestView | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`${SELECT} WHERE r.id = ${id}`);
        return row === null ? null : toView(row);
    }
}
