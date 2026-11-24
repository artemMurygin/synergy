/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../shared/ddd';
import { AccessRole } from '../domain/access/access-role';
import {
    PermissionScopeInvalidError,
    PermissionUnknownError,
    RoleNameTakenError,
    RoleNotFoundError,
    RoleSystemProtectedError,
} from '../domain/access/errors';
import { InvalidRoleNameError, RoleName } from '../domain/access/role-name';
import { RoleAudit } from './role-audit';
import { UpdateRoleUseCase } from './update-role.use-case';
import { FakeRoleQuery, FakeRoles, NOW, fakeTx } from './test-doubles';

const LATER = new Date('2026-02-01T00:00:00Z');

function setup() {
    const roles = new FakeRoles();
    const published: DomainEvent[] = [];
    const events = {
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    };
    const useCase = new UpdateRoleUseCase(
        roles,
        new FakeRoleQuery(roles),
        fakeTx,
        new RoleAudit(events),
        { now: () => LATER },
    );
    return { roles, published, useCase };
}

function custom(roles: FakeRoles, id: string, name: string) {
    roles.byId.set(
        id,
        AccessRole.create({
            id,
            name: RoleName.of(name),
            description: 'old',
            grants: [{ permission: 'tasks.read', scope: 'own' }, { permission: 'tasks.create' }],
            now: NOW,
        }),
    );
}

function system(roles: FakeRoles, id: string, key: 'admin' | 'employee') {
    roles.byId.set(
        id,
        AccessRole.restore({
            id,
            name: RoleName.of(key),
            description: '',
            systemKey: key,
            grants: [{ permission: 'tasks.create' }],
            createdAt: NOW,
            updatedAt: NOW,
        }),
    );
}

describe('UpdateRoleUseCase', () => {
    it('replaces the whole grant set', async () => {
        const { roles, useCase } = setup();
        custom(roles, 'r1', 'Sales');
        roles.assignments.set('r1', 3);

        const view = await useCase.execute('adm', 'r1', {
            grants: [{ permission: 'transcripts.read', scope: 'all' }],
        });

        expect(view.grants).toEqual([{ permission: 'transcripts.read', scope: 'all' }]);
        expect(view.employeeCount).toBe(3);
        expect(roles.byId.get('r1')?.grants).toEqual([
            { permission: 'transcripts.read', scope: 'all' },
        ]);
        expect(roles.byId.get('r1')?.updatedAt).toEqual(LATER);
    });

    it('changes name and description, leaves grants when omitted', async () => {
        const { roles, useCase } = setup();
        custom(roles, 'r1', 'Sales');

        const view = await useCase.execute('adm', 'r1', { name: ' Office ', description: 'new' });

        expect(view).toMatchObject({ name: 'Office', description: 'new', permissionCount: 2 });
    });

    it('allows keeping the own name and rejects a name taken by another role', async () => {
        const { roles, useCase } = setup();
        custom(roles, 'r1', 'Sales');
        custom(roles, 'r2', 'Support');

        await expect(
            useCase.execute('adm', 'r1', { name: 'SALES', description: 'x' }),
        ).resolves.toMatchObject({ name: 'SALES' });
        await expect(useCase.execute('adm', 'r2', { name: ' sales ' })).rejects.toBeInstanceOf(
            RoleNameTakenError,
        );
    });

    it('rejects invalid name, unknown permission and wrong scope without saving', async () => {
        const { roles, useCase } = setup();
        custom(roles, 'r1', 'Sales');
        roles.save.mockClear();

        await expect(useCase.execute('adm', 'r1', { name: '  ' })).rejects.toBeInstanceOf(
            InvalidRoleNameError,
        );
        await expect(
            useCase.execute('adm', 'r1', { grants: [{ permission: 'x.y' }] }),
        ).rejects.toBeInstanceOf(PermissionUnknownError);
        await expect(
            useCase.execute('adm', 'r1', {
                grants: [{ permission: 'tasks.create', scope: 'all' }],
            }),
        ).rejects.toBeInstanceOf(PermissionScopeInvalidError);
        expect(roles.save).not.toHaveBeenCalled();
    });

    it('throws RoleNotFoundError for an unknown id', async () => {
        const { useCase } = setup();
        await expect(useCase.execute('adm', 'nope', { name: 'a' })).rejects.toBeInstanceOf(
            RoleNotFoundError,
        );
    });

    it('protects the admin role completely and renaming of system roles', async () => {
        const { roles, published, useCase } = setup();
        system(roles, 'adm-role', 'admin');
        system(roles, 'emp-role', 'employee');

        await expect(
            useCase.execute('a', 'adm-role', { grants: [{ permission: 'tasks.create' }] }),
        ).rejects.toBeInstanceOf(RoleSystemProtectedError);
        await expect(useCase.execute('a', 'adm-role', { description: 'x' })).rejects.toBeInstanceOf(
            RoleSystemProtectedError,
        );
        await expect(useCase.execute('a', 'emp-role', { name: 'boss' })).rejects.toBeInstanceOf(
            RoleSystemProtectedError,
        );
        expect(published).toHaveLength(0);
    });

    it('allows editing grants of a non-admin system role', async () => {
        const { roles, useCase } = setup();
        system(roles, 'emp-role', 'employee');

        const view = await useCase.execute('a', 'emp-role', {
            grants: [{ permission: 'tasks.read', scope: 'all' }],
        });

        expect(view.system).toBe(true);
        expect(view.grants).toEqual([{ permission: 'tasks.read', scope: 'all' }]);
    });

    it('publishes RoleChanged(updated) with the actor', async () => {
        const { roles, published, useCase } = setup();
        custom(roles, 'r1', 'Sales');

        await useCase.execute('adm', 'r1', { description: 'z' });

        expect(published).toHaveLength(1);
        expect(published[0]).toMatchObject({
            roleId: 'r1',
            change: 'updated',
            actorId: 'adm',
            changedAt: LATER.toISOString(),
        });
    });
});
