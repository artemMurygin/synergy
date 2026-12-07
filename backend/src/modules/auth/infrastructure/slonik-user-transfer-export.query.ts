import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { UserTransferExportQuery } from '../domain/ports/user-transfer-export-query.port';
import type {
    TransferredDepartment,
    TransferredUser,
    UserTransferSnapshot,
} from '../domain/user-transfer-snapshot';

const departmentRow = z.object({
    id: z.string(),
    name: z.string(),
    parent_id: z.string().nullable(),
    head_id: z.string().nullable(),
});

const userRow = z.object({
    id: z.string(),
    login: z.string(),
    password_hash: z.string(),
    must_change_password: z.boolean(),
    is_active: z.boolean(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
    department_id: z.string().nullable(),
    position: z.string().nullable(),
    email: z.string().nullable(),
    scrm_employee_id: z.string().nullable(),
    roles: z.array(z.enum(['admin', 'developer'])),
});

function nonEmpty(value: string | null): string | undefined {
    return value === null || value === '' ? undefined : value;
}

function toDepartment(raw: unknown): TransferredDepartment {
    const row = departmentRow.parse(raw);
    return {
        id: row.id,
        name: row.name,
        ...(row.parent_id !== null ? { parent: row.parent_id } : {}),
        ...(row.head_id !== null ? { head: row.head_id } : {}),
    };
}

function toUser(raw: unknown): TransferredUser {
    const row = userRow.parse(raw);
    const profile: Partial<TransferredUser> = {};
    const lastName = nonEmpty(row.last_name);
    const firstName = nonEmpty(row.first_name);
    const middleName = nonEmpty(row.middle_name);
    const departmentId = nonEmpty(row.department_id);
    const position = nonEmpty(row.position);
    const email = nonEmpty(row.email);
    const scrmEmployeeId = nonEmpty(row.scrm_employee_id);
    if (lastName !== undefined) profile.lastName = lastName;
    if (firstName !== undefined) profile.firstName = firstName;
    if (middleName !== undefined) profile.middleName = middleName;
    if (departmentId !== undefined) profile.departmentId = departmentId;
    if (position !== undefined) profile.position = position;
    if (email !== undefined) profile.email = email;
    if (scrmEmployeeId !== undefined) profile.scrmEmployeeId = scrmEmployeeId;
    return {
        id: row.id,
        login: row.login,
        passwordHash: row.password_hash,
        mustChangePassword: row.must_change_password,
        isActive: row.is_active,
        ...profile,
        roles: row.roles,
    };
}

@Injectable()
export class SlonikUserTransferExportQuery extends UserTransferExportQuery {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async snapshot(): Promise<UserTransferSnapshot> {
        const executor = this.tx.executor();
        const departments = await executor.any(sql.unsafe`
            SELECT d.id, d.name, d.parent_id,
                   CASE WHEN h.is_active THEN h.id END AS head_id
            FROM auth_departments d
            LEFT JOIN auth_users h ON h.id = d.head_user_id
            ORDER BY d.id`);
        const users = await executor.any(sql.unsafe`
            SELECT u.id, u.login, u.password_hash, u.must_change_password, u.is_active,
                   p.last_name, p.first_name, p.middle_name, p.department_id,
                   p.position, p.email, p.scrm_employee_id,
                   COALESCE(
                       (SELECT jsonb_agg(ar.system_key ORDER BY ar.system_key)
                        FROM auth_user_roles r
                        JOIN auth_roles ar ON ar.id = r.role_id
                        WHERE r.user_id = u.id AND ar.system_key IN ('admin', 'developer')),
                       '[]'::jsonb
                   ) AS roles
            FROM auth_users u
            LEFT JOIN auth_user_profiles p ON p.user_id = u.id
            ORDER BY u.login, u.id`);
        return { departments: departments.map(toDepartment), users: users.map(toUser) };
    }
}
