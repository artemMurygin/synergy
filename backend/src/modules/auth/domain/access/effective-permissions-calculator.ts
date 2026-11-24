import type { AccessRole } from './access-role';
import { EffectivePermissions } from './effective-permissions';
import type { Permission } from './permission';
import type { PermissionScope } from './permission-scope';

/** Merges the grants of user roles; the system `employee` role is always added. */
export class EffectivePermissionsCalculator {
    constructor(private readonly employeeRole: AccessRole) {}

    merge(roles: readonly AccessRole[]): EffectivePermissions {
        const raw = new Map<Permission, Set<PermissionScope>>();
        for (const role of [this.employeeRole, ...roles]) {
            for (const grant of role.grants) {
                const scopes = raw.get(grant.permission) ?? new Set<PermissionScope>();
                if (grant.scope !== undefined) scopes.add(grant.scope);
                raw.set(grant.permission, scopes);
            }
        }
        return EffectivePermissions.from(raw);
    }
}
