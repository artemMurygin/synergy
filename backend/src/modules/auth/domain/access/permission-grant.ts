import type { Permission } from './permission';
import type { PermissionScope } from './permission-scope';

/** A permission of a role; `scope` is present only for scoped permissions. */
export interface PermissionGrant {
    readonly permission: Permission;
    readonly scope?: PermissionScope;
}
