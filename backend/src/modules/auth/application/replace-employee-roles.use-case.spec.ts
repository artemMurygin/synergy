/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../shared/ddd';
import { RoleChangedEvent } from '../contracts/role-changed.event';
import { AccessRole, type SystemRoleKey } from '../domain/access/access-role';
import { RoleNotFoundError } from '../domain/access/errors';
import { RoleName } from '../domain/access/role-name';
import {
    AdminSelfRemovalForbiddenError,
    EmployeeNotFoundError,
    LastAdminError,
} from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { User } from '../domain/user';
import { ActiveAdminGuard } from './active-admin-guard';
import { ReplaceEmployeeRolesUseCase } from './replace-employee-roles.use-case';
import { RoleAudit } from './role-audit';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakeProfiles,
    FakeRoles,
    FakeUsers,
    NOW,
    fakeClock,
    fakeTx,
} from './test-doubles';

const ADMIN = 'role-admin';
const SALES = 'role-sales';
const SUPPORT = 'role-support';
const EMPLOYEE = 'role-employee';

function role(id: string, name: string, systemKey: SystemRoleKey | null) {
    return AccessRole.restore({
        id,
        name: RoleName.of(name),
        description: '',
        systemKey,
        grants: [],
        createdAt: NOW,
        updatedAt: NOW,
    });
}

function setup() {
    const users = new FakeUsers();
    users.adminRoleIds.add(ADMIN);
    const roles = new FakeRoles();
    for (const r of [
        role(ADMIN, 'Администратор', 'admin'),
        role(EMPLOYEE, 'Сотрудник', 'employee'),
        role(SALES, 'Продажи', null),
        role(SUPPORT, 'Поддержка', null),
    ]) {
        roles.byId.set(r.id, r);
    }
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const query = new FakeEmployeeQuery(users, profiles, departments, roles);
    const lock = new FakeAdminLock();
    const guard = new ActiveAdminGuard(users, lock, fakeTx);
    const published: DomainEvent[] = [];
    const audit = new RoleAudit({
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    });
    const useCase = new ReplaceEmployeeRolesUseCase(users, guard, query, roles, audit, fakeClock);
    return { users, lock, published, useCase };
}

function addUser(users: FakeUsers, id: string, roleIds: string[], active = true) {
    users.byId.set(
        id,
        User.restore({
            id,
            login: Login.of(id),
            passwordHash: PasswordHash.of('h'),
            mustChangePassword: false,
            isActive: active,
            createdAt: NOW,
            passwordChangedAt: NOW,
            roleIds,
        }),
    );
}

describe('ReplaceEmployeeRolesUseCase', () => {
    it('replaces the whole role set by ids and returns the roles with names', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', [SALES]);

        const view = await useCase.execute('a', 'ivan', [SUPPORT]);

        expect(view.roles).toEqual([{ id: SUPPORT, name: 'Поддержка' }]);
        expect(users.byId.get('ivan')?.roleIds).toEqual([SUPPORT]);
    });

    it('accepts an empty set and leaves no explicit roles', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', [SALES]);

        const view = await useCase.execute('a', 'ivan', []);

        expect(view.roles).toEqual([]);
    });

    it('drops duplicates and the implicit employee role', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', []);

        await useCase.execute('a', 'ivan', [SALES, SALES, EMPLOYEE]);

        expect(users.byId.get('ivan')?.roleIds).toEqual([SALES]);
    });

    it('rejects an unknown role id with RoleNotFoundError and changes nothing', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', [SALES]);

        await expect(useCase.execute('a', 'ivan', [SUPPORT, 'ghost'])).rejects.toBeInstanceOf(
            RoleNotFoundError,
        );
        expect(users.replaceRoleIds).not.toHaveBeenCalled();
        expect(users.byId.get('ivan')?.roleIds).toEqual([SALES]);
    });

    it('rejects an unknown employee with EmployeeNotFoundError', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);

        await expect(useCase.execute('a', 'ghost', [SALES])).rejects.toBeInstanceOf(
            EmployeeNotFoundError,
        );
    });

    it('refuses to remove admin from the last active admin with LastAdminError', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'boss', [ADMIN], false);

        await expect(useCase.execute('x', 'a', [SALES])).rejects.toBeInstanceOf(LastAdminError);
    });

    it('allows removing admin from another admin while a second active admin exists', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'b', [ADMIN]);

        const view = await useCase.execute('a', 'b', []);

        expect(view.roles).toEqual([]);
    });

    it('does not count a dismissed admin as the second one', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'b', [ADMIN], false);

        await expect(useCase.execute('x', 'a', [])).rejects.toBeInstanceOf(LastAdminError);
    });

    it('forbids the actor to remove admin from himself even when other admins exist', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'b', [ADMIN]);

        await expect(useCase.execute('a', 'a', [SALES])).rejects.toBeInstanceOf(
            AdminSelfRemovalForbiddenError,
        );
        expect(users.replaceRoleIds).not.toHaveBeenCalled();
    });

    it('lets the actor change his other roles while keeping admin', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', [ADMIN]);

        const view = await useCase.execute('a', 'a', [ADMIN, SALES]);

        expect(view.roles.map((r) => r.id).sort()).toEqual([ADMIN, SALES].sort());
    });

    it('takes the admin lock when it runs', async () => {
        const { users, lock, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'b', [ADMIN]);

        await useCase.execute('a', 'b', [SALES]);

        expect(lock.acquire).toHaveBeenCalledTimes(1);
    });

    it('records one audit event per added or removed role, ids only', async () => {
        const { users, published, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', [SALES]);

        await useCase.execute('a', 'ivan', [SUPPORT]);

        const events = published.filter(
            (e): e is RoleChangedEvent => e instanceof RoleChangedEvent,
        );
        expect(events.map((e) => e.roleId).sort()).toEqual([SALES, SUPPORT].sort());
        expect(events.every((e) => e.change === 'assigned')).toBe(true);
    });

    it('records nothing when the set does not change', async () => {
        const { users, published, useCase } = setup();
        addUser(users, 'a', [ADMIN]);
        addUser(users, 'ivan', [SALES]);

        await useCase.execute('a', 'ivan', [SALES]);

        expect(published).toEqual([]);
    });
});
