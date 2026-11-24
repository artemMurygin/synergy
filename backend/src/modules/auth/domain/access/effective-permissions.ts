import type { Permission } from './permission';
import type { PermissionGrant } from './permission-grant';
import type { PermissionScope } from './permission-scope';

/** Normalized scopes of one permission: `[all]`, or `department`/`subordinates`, or `[own]`. */
export type EffectiveScopes = readonly PermissionScope[];

/** Merged permissions of a user. Absence of a permission means denial. */
export class EffectivePermissions {
    private constructor(private readonly entries: ReadonlyMap<Permission, EffectiveScopes>) {}

    /** Builds from raw scope collections; an unscoped permission has no scopes. */
    static from(raw: ReadonlyMap<Permission, ReadonlySet<PermissionScope>>): EffectivePermissions {
        const entries = new Map<Permission, EffectiveScopes>();
        for (const [permission, scopes] of raw) {
            entries.set(permission, normalize(scopes));
        }
        return new EffectivePermissions(entries);
    }

    has(permission: Permission): boolean {
        return this.entries.has(permission);
    }

    scopesOf(permission: Permission): EffectiveScopes {
        return this.entries.get(permission) ?? [];
    }

    toGrants(): PermissionGrant[] {
        const grants: PermissionGrant[] = [];
        for (const [permission, scopes] of this.entries) {
            if (scopes.length === 0) {
                grants.push({ permission });
                continue;
            }
            for (const scope of scopes) {
                grants.push({ permission, scope });
            }
        }
        return grants;
    }
}

function normalize(scopes: ReadonlySet<PermissionScope>): EffectiveScopes {
    if (scopes.size === 0) return [];
    if (scopes.has('all')) return ['all'];
    const wide: PermissionScope[] = [];
    if (scopes.has('department')) wide.push('department');
    if (scopes.has('subordinates')) wide.push('subordinates');
    return wide.length > 0 ? wide : ['own'];
}
