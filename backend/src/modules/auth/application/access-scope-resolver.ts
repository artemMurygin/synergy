import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../shared/context/request-context';
import type { AccessRole, SystemRoleKey } from '../domain/access/access-role';
import { EffectivePermissionsCalculator } from '../domain/access/effective-permissions-calculator';
import { EffectivePermissions } from '../domain/access/effective-permissions';
import { OwnerScope } from '../domain/access/owner-scope';
import type { Permission } from '../domain/access/permission';
import { EMPLOYEE_ROLE_ID } from '../domain/access/system-roles';
import { HierarchyQuery } from '../domain/ports/hierarchy-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';

/** Depth limit of the subordinate subtree. */
const MAX_HIERARCHY_DEPTH = 20;

export interface EffectiveAccess {
    permissions: EffectivePermissions;
    /** System roles that go into the token (admin, developer); `employee` is implicit. */
    systemRoles: SystemRoleKey[];
}

type Memo = Map<string, Promise<unknown>>;

/** Per-request memo, keyed by the request context object; no memo outside a request. */
const memos = new WeakMap<object, Memo>();

function memoized<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const ids = RequestContext.getIds();
    if (ids === undefined) return compute();
    let memo = memos.get(ids);
    if (memo === undefined) {
        memo = new Map();
        memos.set(ids, memo);
    }
    const cached = memo.get(key);
    if (cached !== undefined) return cached as Promise<T>;
    const pending = compute();
    memo.set(key, pending);
    return pending;
}

/** Facade of access rights for other modules: scopes and effective permissions of a user. */
@Injectable()
export class AccessScopeResolver {
    constructor(
        private readonly users: UserRepository,
        private readonly roles: RoleRepository,
        private readonly hierarchy: HierarchyQuery,
    ) {}

    /** Owners whose objects the user may reach with the permission; empty without the right. */
    resolve(userId: string, permission: Permission): Promise<OwnerScope> {
        return memoized(`scope:${userId}:${permission}`, () => this.compute(userId, permission));
    }

    /** Rights are read on every call, so a role change is visible without a new token. */
    effective(userId: string): Promise<EffectiveAccess> {
        return memoized(`effective:${userId}`, () => this.computeEffective(userId));
    }

    private async compute(userId: string, permission: Permission): Promise<OwnerScope> {
        const { permissions } = await this.computeEffective(userId);
        const scopes = permissions.scopesOf(permission);
        if (!permissions.has(permission)) return OwnerScope.none();
        // An unscoped permission or the narrowest scope reaches only the user's own objects.
        let result = OwnerScope.of([userId]);
        for (const scope of scopes) {
            if (scope === 'all') return OwnerScope.all();
            if (scope === 'department') {
                // Empty without a department, so it collapses to `own`.
                result = result.union(
                    OwnerScope.of(await this.hierarchy.departmentMembers(userId)),
                );
            }
            if (scope === 'subordinates') {
                result = result.union(
                    OwnerScope.of(await this.hierarchy.subordinatesOf(userId, MAX_HIERARCHY_DEPTH)),
                );
            }
        }
        return result;
    }

    private async computeEffective(userId: string): Promise<EffectiveAccess> {
        const user = await this.users.findById(userId);
        if (user?.canSignIn() !== true)
            return { permissions: EffectivePermissions.from(new Map()), systemRoles: [] };
        const found = await this.roles.findByIds([...user.roleIds, EMPLOYEE_ROLE_ID]);
        const employeeRole = found.find((role) => role.id === EMPLOYEE_ROLE_ID);
        if (employeeRole === undefined) throw new Error('System role "employee" is missing');
        const assigned = found.filter((role) => role.id !== EMPLOYEE_ROLE_ID);
        return {
            permissions: new EffectivePermissionsCalculator(employeeRole).merge(assigned),
            systemRoles: systemKeys(assigned),
        };
    }
}

function systemKeys(roles: readonly AccessRole[]): SystemRoleKey[] {
    const keys = new Set<SystemRoleKey>();
    for (const role of roles) {
        if (role.systemKey !== null && role.systemKey !== 'employee') keys.add(role.systemKey);
    }
    return [...keys];
}
