import { describe, expect, it } from 'vitest';
import { RequestContext } from '../../../shared/context/request-context';
import { AccessRole } from '../domain/access/access-role';
import type { PermissionGrant } from '../domain/access/permission-grant';
import { RoleName } from '../domain/access/role-name';
import { EMPLOYEE_ROLE_ID } from '../domain/access/system-roles';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { User } from '../domain/user';
import { AccessScopeResolver } from './access-scope-resolver';
import { FakeProfiles, FakeHierarchy, FakeRoles, FakeUsers, NOW } from './test-doubles';

const ME = 'u-me';
const BOSS = 'u-boss';

function role(
    id: string,
    name: string,
    grants: PermissionGrant[],
    systemKey = null as never,
): AccessRole {
    return AccessRole.restore({
        id,
        name: RoleName.of(name),
        description: '',
        systemKey,
        grants,
        createdAt: NOW,
        updatedAt: NOW,
    });
}

function user(id: string, roleIds: string[] = [], isActive = true): User {
    return User.restore({
        id,
        login: Login.of(id),
        passwordHash: PasswordHash.of('h'),
        mustChangePassword: false,
        isActive,
        createdAt: NOW,
        passwordChangedAt: NOW,
        roleIds,
    });
}

function setup(): {
    users: FakeUsers;
    roles: FakeRoles;
    hierarchy: FakeHierarchy;
    resolver: AccessScopeResolver;
} {
    const users = new FakeUsers();
    const roles = new FakeRoles();
    const hierarchy = new FakeHierarchy(new FakeProfiles());
    roles.byId.set(
        EMPLOYEE_ROLE_ID,
        role(
            EMPLOYEE_ROLE_ID,
            'Сотрудник',
            [{ permission: 'tasks.read', scope: 'own' }, { permission: 'tasks.create' }],
            'employee' as never,
        ),
    );
    users.byId.set(ME, user(ME));
    const resolver = new AccessScopeResolver(users, roles, hierarchy);
    return { users, roles, hierarchy, resolver };
}

describe('AccessScopeResolver.resolve', () => {
    it('own: only the user himself', async () => {
        const { resolver } = setup();
        const scope = await resolver.resolve(ME, 'tasks.read');
        expect(scope.isAll).toBe(false);
        expect([...scope.userIds]).toEqual([ME]);
    });

    it('denies a permission the user does not have', async () => {
        const { resolver } = setup();
        expect((await resolver.resolve(ME, 'tasks.delete')).isEmpty).toBe(true);
    });

    it('unscoped permission resolves to the user himself', async () => {
        const { resolver } = setup();
        expect([...(await resolver.resolve(ME, 'tasks.create')).userIds]).toEqual([ME]);
    });

    it('department: self and active department members', async () => {
        const { resolver, roles, users, hierarchy } = setup();
        roles.byId.set(
            'r1',
            role('r1', 'Dep', [{ permission: 'tasks.read', scope: 'department' }]),
        );
        users.byId.set(ME, user(ME, ['r1']));
        hierarchy.departmentMembers.mockResolvedValue(['a', 'b']);
        const scope = await resolver.resolve(ME, 'tasks.read');
        expect([...scope.userIds].sort()).toEqual(['a', 'b', ME].sort());
    });

    it('department without a department collapses to own', async () => {
        const { resolver, roles, users } = setup();
        roles.byId.set(
            'r1',
            role('r1', 'Dep', [{ permission: 'tasks.read', scope: 'department' }]),
        );
        users.byId.set(ME, user(ME, ['r1']));
        expect([...(await resolver.resolve(ME, 'tasks.read')).userIds]).toEqual([ME]);
    });

    it('subordinates: self and the subtree', async () => {
        const { resolver, roles, users, hierarchy } = setup();
        roles.byId.set(
            'r1',
            role('r1', 'Boss', [{ permission: 'tasks.read', scope: 'subordinates' }]),
        );
        users.byId.set(BOSS, user(BOSS, ['r1']));
        hierarchy.subordinatesOf.mockResolvedValue(['s1', 's2']);
        const scope = await resolver.resolve(BOSS, 'tasks.read');
        expect([...scope.userIds].sort()).toEqual(['s1', 's2', BOSS].sort());
        expect(hierarchy.subordinatesOf).toHaveBeenCalledWith(BOSS, 20);
    });

    it('unites department and subordinates', async () => {
        const { resolver, roles, users, hierarchy } = setup();
        roles.byId.set('r1', role('r1', 'D', [{ permission: 'tasks.read', scope: 'department' }]));
        roles.byId.set(
            'r2',
            role('r2', 'S', [{ permission: 'tasks.read', scope: 'subordinates' }]),
        );
        users.byId.set(ME, user(ME, ['r1', 'r2']));
        hierarchy.departmentMembers.mockResolvedValue(['d1']);
        hierarchy.subordinatesOf.mockResolvedValue(['s1']);
        const scope = await resolver.resolve(ME, 'tasks.read');
        expect([...scope.userIds].sort()).toEqual(['d1', 's1', ME].sort());
    });

    it('all wins over narrower scopes of other roles', async () => {
        const { resolver, roles, users } = setup();
        roles.byId.set('r1', role('r1', 'All', [{ permission: 'tasks.read', scope: 'all' }]));
        users.byId.set(ME, user(ME, ['r1']));
        expect((await resolver.resolve(ME, 'tasks.read')).isAll).toBe(true);
    });

    it('a dismissed user gets an empty scope', async () => {
        const { resolver, users } = setup();
        users.byId.set('gone', user('gone', [], false));
        expect((await resolver.resolve('gone', 'tasks.read')).isEmpty).toBe(true);
    });

    it('an unknown user gets an empty scope', async () => {
        const { resolver } = setup();
        expect((await resolver.resolve('nobody', 'tasks.read')).isEmpty).toBe(true);
    });

    it('memoizes within one request only', async () => {
        const { resolver, users } = setup();
        await RequestContext.run({ requestId: 'r', correlationId: 'c' }, async () => {
            await resolver.resolve(ME, 'tasks.read');
            await resolver.resolve(ME, 'tasks.read');
        });
        expect(users.findById).toHaveBeenCalledTimes(1);
        await resolver.resolve(ME, 'tasks.read');
        await resolver.resolve(ME, 'tasks.read');
        expect(users.findById).toHaveBeenCalledTimes(3);
    });
});

describe('AccessScopeResolver.effective', () => {
    it('lists permission and scope pairs plus system roles', async () => {
        const { resolver, roles, users } = setup();
        roles.byId.set(
            'adm',
            role('adm', 'Admin', [{ permission: 'tasks.read', scope: 'all' }], 'admin' as never),
        );
        users.byId.set(ME, user(ME, ['adm']));
        const effective = await resolver.effective(ME);
        expect(effective.systemRoles).toEqual(['admin']);
        expect(effective.permissions.toGrants()).toEqual(
            expect.arrayContaining([
                { permission: 'tasks.read', scope: 'all' },
                { permission: 'tasks.create' },
            ]),
        );
    });

    it('a role change shows up on the next call without a new token', async () => {
        const { resolver, roles, users } = setup();
        expect((await resolver.effective(ME)).permissions.has('tasks.delete')).toBe(false);
        roles.byId.set('r1', role('r1', 'Del', [{ permission: 'tasks.delete', scope: 'own' }]));
        users.byId.set(ME, user(ME, ['r1']));
        expect((await resolver.effective(ME)).permissions.has('tasks.delete')).toBe(true);
        users.byId.set(ME, user(ME, []));
        expect((await resolver.effective(ME)).permissions.has('tasks.delete')).toBe(false);
    });

    it('a dismissed or unknown user has no permissions and no roles', async () => {
        const { resolver, users } = setup();
        users.byId.set('gone', user('gone', [], false));
        for (const id of ['gone', 'nobody']) {
            const effective = await resolver.effective(id);
            expect(effective.permissions.toGrants()).toEqual([]);
            expect(effective.systemRoles).toEqual([]);
        }
    });
});
