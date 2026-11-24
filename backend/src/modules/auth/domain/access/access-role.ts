import { RoleSystemProtectedError } from './errors';
import type { Permission } from './permission';
import type { PermissionGrant } from './permission-grant';
import { PermissionCatalog } from './permission-catalog';
import type { RoleName } from './role-name';

export type SystemRoleKey = 'admin' | 'developer' | 'employee';

export interface AccessRoleProps {
    id: string;
    name: RoleName;
    description: string;
    systemKey: SystemRoleKey | null;
    grants: readonly PermissionGrant[];
    createdAt: Date;
    updatedAt: Date;
}

function validated(grants: readonly PermissionGrant[]): PermissionGrant[] {
    const byPermission = new Map<Permission, PermissionGrant>();
    for (const grant of grants) {
        const checked = PermissionCatalog.parseGrant(grant.permission, grant.scope);
        byPermission.set(checked.permission, checked);
    }
    return [...byPermission.values()];
}

function adminGrants(): PermissionGrant[] {
    return PermissionCatalog.permissions().map((permission) =>
        PermissionCatalog.isScoped(permission)
            ? { permission, scope: 'all' as const }
            : { permission },
    );
}

/** Role aggregate: name, description and a set of permission grants. */
export class AccessRole {
    private _name: RoleName;
    private _description: string;
    private _grants: PermissionGrant[];
    private _updatedAt: Date;

    private constructor(
        readonly id: string,
        name: RoleName,
        description: string,
        readonly systemKey: SystemRoleKey | null,
        grants: PermissionGrant[],
        readonly createdAt: Date,
        updatedAt: Date,
    ) {
        this._name = name;
        this._description = description;
        this._grants = grants;
        this._updatedAt = updatedAt;
    }

    static create(input: {
        id: string;
        name: RoleName;
        description: string;
        grants: readonly PermissionGrant[];
        now: Date;
    }): AccessRole {
        return new AccessRole(
            input.id,
            input.name,
            input.description,
            null,
            validated(input.grants),
            input.now,
            input.now,
        );
    }

    static restore(props: AccessRoleProps): AccessRole {
        return new AccessRole(
            props.id,
            props.name,
            props.description,
            props.systemKey,
            props.systemKey === 'admin' ? adminGrants() : validated(props.grants),
            props.createdAt,
            props.updatedAt,
        );
    }

    get isSystem(): boolean {
        return this.systemKey !== null;
    }

    get name(): RoleName {
        return this._name;
    }

    /** `admin` always has the whole catalog with scope `all`. */
    get description(): string {
        return this._description;
    }

    get grants(): readonly PermissionGrant[] {
        return this.systemKey === 'admin' ? adminGrants() : [...this._grants];
    }

    get updatedAt(): Date {
        return this._updatedAt;
    }

    replaceGrants(grants: readonly PermissionGrant[], now: Date): void {
        if (this.systemKey === 'admin') {
            throw new RoleSystemProtectedError();
        }
        this._grants = validated(grants);
        this._updatedAt = now;
    }

    rename(name: RoleName, now: Date): void {
        if (this.isSystem) {
            throw new RoleSystemProtectedError();
        }
        this._name = name;
        this._updatedAt = now;
    }

    changeDescription(description: string, now: Date): void {
        if (this.systemKey === 'admin') {
            throw new RoleSystemProtectedError();
        }
        this._description = description;
        this._updatedAt = now;
    }

    assertDeletable(): void {
        if (this.isSystem) {
            throw new RoleSystemProtectedError();
        }
    }
}
