import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import type { AccessRole } from '../domain/access/access-role';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { hydrateRoles, ROLE_COLUMNS } from './slonik-role.mapping';

@Injectable()
export class SlonikRoleRepository extends RoleRepository {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async save(role: AccessRole): Promise<void> {
        const executor = this.tx.executor();
        await executor.query(sql.unsafe`
            INSERT INTO auth_roles (id, name, name_key, description, system_key, created_at, updated_at)
            VALUES (${role.id}, ${role.name.value}, ${role.name.key}, ${role.description},
                    ${role.systemKey}, ${sql.timestamp(role.createdAt)}, ${sql.timestamp(role.updatedAt)})
            ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                name_key = EXCLUDED.name_key,
                description = EXCLUDED.description,
                updated_at = EXCLUDED.updated_at`);
        await executor.query(sql.unsafe`
            DELETE FROM auth_role_permissions WHERE role_id = ${role.id}`);
        for (const grant of role.grants) {
            await executor.query(sql.unsafe`
                INSERT INTO auth_role_permissions (role_id, permission, scope)
                VALUES (${role.id}, ${grant.permission}, ${grant.scope ?? null})`);
        }
    }

    async findById(id: string): Promise<AccessRole | null> {
        const roles = await this.findByIds([id]);
        return roles.length === 0 ? null : roles[0];
    }

    async findByIds(ids: readonly string[]): Promise<AccessRole[]> {
        if (ids.length === 0) return [];
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT ${ROLE_COLUMNS} FROM auth_roles r
            WHERE r.id = ANY(${sql.array([...new Set(ids)], 'uuid')})
            ORDER BY r.name_key`);
        return hydrateRoles(executor, rows);
    }

    async findByNameKey(nameKey: string): Promise<AccessRole | null> {
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT ${ROLE_COLUMNS} FROM auth_roles r WHERE r.name_key = ${nameKey}`);
        const roles = await hydrateRoles(executor, rows);
        return roles.length === 0 ? null : roles[0];
    }

    async delete(id: string): Promise<void> {
        await this.tx.executor().query(sql.unsafe`DELETE FROM auth_roles WHERE id = ${id}`);
    }
}
