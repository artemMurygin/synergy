import { Inject, Injectable } from '@nestjs/common';
import { sql, UniqueIntegrityConstraintViolationError, type DatabasePool } from 'slonik';
import { z } from 'zod';
import { PG_POOL } from '../../../database/postgres/database.constants';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { formatFullName } from '../../../shared/people/full-name';
import { LoginTakenError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { UserRepository } from '../domain/ports/user-repository.port';
import { User } from '../domain/user';
import { Role } from '../domain/role';
import type { UserSearch } from '../domain/user-search';
import type { UserSummary } from '../domain/user-summary';

const LOGIN_INDEX = 'auth_users_login_lower_idx';

const userRow = z.object({
    id: z.string(),
    login: z.string(),
    password_hash: z.string(),
    must_change_password: z.boolean(),
    is_active: z.boolean(),
    created_at: z.number(),
    password_changed_at: z.number().nullable(),
    role_ids: z.array(z.string()),
});

const summaryRow = z.object({
    id: z.string(),
    login: z.string(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
});

function toSummary(raw: unknown): UserSummary {
    const row = summaryRow.parse(raw);
    return {
        id: row.id,
        login: row.login,
        fullName: formatFullName(
            { lastName: row.last_name, firstName: row.first_name, middleName: row.middle_name },
            row.login,
        ),
    };
}

const COLUMNS = sql.fragment`
    id, login, password_hash, must_change_password, is_active,
    (extract(epoch FROM created_at) * 1000)::float8 AS created_at,
    (extract(epoch FROM password_changed_at) * 1000)::float8 AS password_changed_at,
    COALESCE(
        (SELECT array_agg(ur.role_id::text ORDER BY ur.role_id)
         FROM auth_user_roles ur WHERE ur.user_id = auth_users.id),
        ARRAY[]::text[]) AS role_ids`;

function toUser(raw: unknown): User {
    const row = userRow.parse(raw);
    const createdAt = new Date(row.created_at);
    return User.restore({
        id: row.id,
        login: Login.of(row.login),
        passwordHash: PasswordHash.of(row.password_hash),
        mustChangePassword: row.must_change_password,
        isActive: row.is_active,
        createdAt,
        passwordChangedAt:
            row.password_changed_at === null ? createdAt : new Date(row.password_changed_at),
        roleIds: row.role_ids,
    });
}

@Injectable()
export class SlonikUserRepository extends UserRepository {
    constructor(
        @Inject(PG_POOL) _pool: DatabasePool,
        private readonly tx: TransactionRunnerPort,
    ) {
        super();
    }

    async findByLogin(login: Login): Promise<User | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM auth_users WHERE lower(login) = ${login.value}`);
        return row === null ? null : toUser(row);
    }

    async findById(id: string): Promise<User | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM auth_users WHERE id = ${id}`);
        return row === null ? null : toUser(row);
    }

    async findByIdForUpdate(id: string): Promise<User | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM auth_users WHERE id = ${id} FOR UPDATE`);
        return row === null ? null : toUser(row);
    }

    async save(user: User): Promise<void> {
        try {
            const isInserted = await this.tx.executor().oneFirst(sql.unsafe`
                INSERT INTO auth_users
                    (id, login, password_hash, must_change_password, is_active, created_at, password_changed_at)
                VALUES (${user.id}, ${user.login.value}, ${user.passwordHash.value},
                        ${user.mustChangePassword}, ${user.isActive},
                        ${sql.timestamp(user.createdAt)}, ${sql.timestamp(user.passwordChangedAt)})
                ON CONFLICT (id) DO UPDATE SET
                    login = EXCLUDED.login,
                    password_hash = EXCLUDED.password_hash,
                    must_change_password = EXCLUDED.must_change_password,
                    is_active = EXCLUDED.is_active,
                    password_changed_at = EXCLUDED.password_changed_at
                RETURNING (xmax = 0) AS is_inserted`);
            if (isInserted === true) await this.replaceRoleIds(user.id, user.roleIds);
        } catch (error) {
            if (
                error instanceof UniqueIntegrityConstraintViolationError &&
                error.constraint === LOGIN_INDEX
            ) {
                throw new LoginTakenError();
            }
            throw error;
        }
    }

    async replaceRoleIds(userId: string, roleIds: readonly string[]): Promise<void> {
        const executor = this.tx.executor();
        await executor.query(sql.unsafe`DELETE FROM auth_user_roles WHERE user_id = ${userId}`);
        const unique = [...new Set(roleIds)];
        if (unique.length === 0) return;
        await executor.query(sql.unsafe`
            INSERT INTO auth_user_roles (user_id, role_id)
            SELECT ${userId}, unnest(${sql.array(unique, 'uuid')})`);
    }

    async findRoles(userId: string): Promise<Role[]> {
        const rows = await this.tx.executor().anyFirst(sql.unsafe`
            SELECT ar.system_key FROM auth_user_roles ur
            JOIN auth_roles ar ON ar.id = ur.role_id
            WHERE ur.user_id = ${userId} AND ar.system_key IN ('admin', 'developer')
            ORDER BY ar.system_key`);
        return rows.map((role) => Role.of(role));
    }

    async assignRoles(userId: string, roles: Role[]): Promise<void> {
        if (roles.length === 0) return;
        await this.tx.executor().query(sql.unsafe`
            INSERT INTO auth_user_roles (user_id, role_id)
            SELECT ${userId}, id FROM auth_roles WHERE system_key = ANY(${sql.array(roles, 'text')})
            ON CONFLICT DO NOTHING`);
    }

    async replaceRoles(userId: string, roles: Role[]): Promise<void> {
        const executor = this.tx.executor();
        await executor.query(sql.unsafe`DELETE FROM auth_user_roles WHERE user_id = ${userId}`);
        await this.assignRoles(userId, roles);
    }

    async setActive(userId: string, active: boolean): Promise<void> {
        await this.tx.executor().query(sql.unsafe`
            UPDATE auth_users SET is_active = ${active} WHERE id = ${userId}`);
    }

    async countActiveAdmins(): Promise<number> {
        const count = await this.tx.executor().oneFirst(sql.unsafe`
            SELECT count(*)::int FROM auth_users u
            WHERE u.is_active
              AND EXISTS (
                  SELECT 1 FROM auth_user_roles r
                  JOIN auth_roles ar ON ar.id = r.role_id
                  WHERE r.user_id = u.id AND ar.system_key = 'admin')`);
        return z.number().parse(count);
    }

    async hasAny(): Promise<boolean> {
        return this.tx.executor().exists(sql.unsafe`SELECT 1 FROM auth_users`);
    }

    async existsByLogin(login: Login): Promise<boolean> {
        return this.tx.executor().exists(sql.unsafe`
            SELECT 1 FROM auth_users WHERE lower(login) = ${login.value}`);
    }

    async searchActive(
        search: UserSearch,
        limit: number,
        offset: number,
    ): Promise<{ items: UserSummary[]; total: number }> {
        const from = sql.fragment`
            FROM auth_users u LEFT JOIN auth_user_profiles p ON p.user_id = u.id`;
        const pattern = search.likePattern;
        const where =
            pattern === null
                ? sql.fragment`u.is_active`
                : sql.fragment`u.is_active AND (
                      u.login ILIKE ${pattern} ESCAPE '\\'
                      OR concat_ws(' ', p.last_name, p.first_name, p.middle_name) ILIKE ${pattern} ESCAPE '\\'
                      OR concat_ws(' ', p.first_name, p.last_name) ILIKE ${pattern} ESCAPE '\\')`;
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT u.id, u.login, p.last_name, p.first_name, p.middle_name
            ${from} WHERE ${where}
            ORDER BY lower(COALESCE(
                NULLIF(concat_ws(' ', p.last_name, p.first_name, p.middle_name), ''), u.login)), u.id
            LIMIT ${limit} OFFSET ${offset}`);
        const count = await executor.oneFirst(sql.unsafe`
            SELECT count(*)::int ${from} WHERE ${where}`);
        return {
            items: rows.map(toSummary),
            total: z.number().parse(count),
        };
    }
}
