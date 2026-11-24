import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { UserDirectoryPort } from '../domain/ports/user-directory.port';
import { isUuid } from './is-uuid';

const loginRow = z.object({ login: z.string() });

const idRow = z.object({ id: z.string() });

const nameRow = z.object({
    login: z.string(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
});

@Injectable()
export class UserDirectory extends UserDirectoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async findLoginById(userId: string): Promise<string | null> {
        if (!isUuid(userId)) return null;
        const row = await this.transactions
            .executor()
            .maybeOne(sql.type(loginRow)`SELECT login FROM auth_users WHERE id = ${userId}`);
        return row?.login ?? null;
    }

    async findFullNameById(userId: string): Promise<string | null> {
        if (!isUuid(userId)) return null;
        const row = await this.transactions.executor().maybeOne(
            sql.type(nameRow)`
                SELECT u.login, p.last_name, p.first_name, p.middle_name
                FROM auth_users u
                LEFT JOIN auth_user_profiles p ON p.user_id = u.id
                WHERE u.id = ${userId}`,
        );
        if (row === null) return null;
        const fullName = [row.last_name, row.first_name, row.middle_name]
            .map((part) => part?.trim() ?? '')
            .filter((part) => part !== '')
            .join(' ');
        return fullName === '' ? row.login : fullName;
    }

    async listActiveDeveloperIds(): Promise<string[]> {
        const rows = await this.transactions.executor().any(
            sql.type(idRow)`
                SELECT u.id
                FROM auth_users u
                WHERE u.is_active
                  AND EXISTS (
                      SELECT 1 FROM auth_user_roles r
                      JOIN auth_roles ar ON ar.id = r.role_id
                      WHERE r.user_id = u.id AND ar.system_key = 'developer')
                ORDER BY u.id`,
        );
        return rows.map((row) => row.id);
    }

    async listActiveAdminIds(): Promise<string[]> {
        const rows = await this.transactions.executor().any(
            sql.type(idRow)`
                SELECT u.id
                FROM auth_users u
                WHERE u.is_active
                  AND EXISTS (
                      SELECT 1 FROM auth_user_roles r
                      JOIN auth_roles ar ON ar.id = r.role_id
                      WHERE r.user_id = u.id AND ar.system_key = 'admin')
                ORDER BY u.id`,
        );
        return rows.map((row) => row.id);
    }
}
