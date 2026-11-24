import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import { AccessRole } from '../domain/access/access-role';
import { PermissionCatalog } from '../domain/access/permission-catalog';
import type { PermissionGrant } from '../domain/access/permission-grant';
import { RoleName } from '../domain/access/role-name';

const roleRow = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    system_key: z.enum(['admin', 'developer', 'employee']).nullable(),
    created_at: z.number(),
    updated_at: z.number(),
});

const grantRow = z.object({
    role_id: z.string(),
    permission: z.string(),
    scope: z.string().nullable(),
});

export const ROLE_COLUMNS = sql.fragment`
    r.id, r.name, r.description, r.system_key,
    (extract(epoch FROM r.created_at) * 1000)::float8 AS created_at,
    (extract(epoch FROM r.updated_at) * 1000)::float8 AS updated_at`;

/** Builds roles from role rows, loading the grants of all of them in one query. */
export async function hydrateRoles(
    executor: CommonQueryMethods,
    rawRoles: readonly unknown[],
): Promise<AccessRole[]> {
    if (rawRoles.length === 0) return [];
    const rows = rawRoles.map((raw) => roleRow.parse(raw));
    const ids = rows.map((row) => row.id);
    const grantRows = await executor.any(sql.unsafe`
        SELECT role_id, permission, scope FROM auth_role_permissions
        WHERE role_id = ANY(${sql.array(ids, 'uuid')})
        ORDER BY permission`);
    const grantsByRole = new Map<string, PermissionGrant[]>();
    for (const raw of grantRows) {
        const grant = grantRow.parse(raw);
        const list = grantsByRole.get(grant.role_id) ?? [];
        list.push(PermissionCatalog.parseGrant(grant.permission, grant.scope));
        grantsByRole.set(grant.role_id, list);
    }
    return rows.map((row) =>
        AccessRole.restore({
            id: row.id,
            name: RoleName.of(row.name),
            description: row.description,
            systemKey: row.system_key,
            grants: grantsByRole.get(row.id) ?? [],
            createdAt: new Date(row.created_at),
            updatedAt: new Date(row.updated_at),
        }),
    );
}
