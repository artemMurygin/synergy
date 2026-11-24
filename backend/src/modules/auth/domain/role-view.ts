import type { AccessRole } from './access/access-role';
import type { PermissionGrant } from './access/permission-grant';

/** Read model of a role for the admin API. */
export interface RoleView {
    id: string;
    name: string;
    description: string;
    system: boolean;
    grants: PermissionGrant[];
    /** Number of grants (permissions) in the role. */
    permissionCount: number;
    /** Number of employees the role is assigned to. */
    employeeCount: number;
}

export function toRoleView(role: AccessRole, employeeCount: number): RoleView {
    const grants = role.grants.map((grant) => ({ ...grant }));
    return {
        id: role.id,
        name: role.name.value,
        description: role.description,
        system: role.isSystem,
        grants,
        permissionCount: grants.length,
        employeeCount,
    };
}
