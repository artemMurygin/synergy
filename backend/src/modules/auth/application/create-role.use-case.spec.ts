/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../shared/ddd';
import { RoleChangedEvent } from '../contracts/role-changed.event';
import {
    PermissionScopeInvalidError,
    PermissionUnknownError,
    RoleNameTakenError,
} from '../domain/access/errors';
import { InvalidRoleNameError } from '../domain/access/role-name';
import { CreateRoleUseCase } from './create-role.use-case';
import { RoleAudit } from './role-audit';
import { FakeRoles, NOW, fakeClock, fakeTx } from './test-doubles';

function setup() {
    const roles = new FakeRoles();
    const published: DomainEvent[] = [];
    const events = {
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    };
    const useCase = new CreateRoleUseCase(roles, fakeTx, new RoleAudit(events), fakeClock);
    return { roles, published, useCase };
}

describe('CreateRoleUseCase', () => {
    it('creates a custom role and returns its view', async () => {
        const { roles, useCase } = setup();

        const view = await useCase.execute('admin-1', {
            name: '  Руководитель  ',
            description: 'desc',
            grants: [
                { permission: 'tasks.read', scope: 'department' },
                { permission: 'tasks.create' },
            ],
        });

        expect(view).toMatchObject({
            name: 'Руководитель',
            description: 'desc',
            system: false,
            permissionCount: 2,
            employeeCount: 0,
        });
        expect(view.grants).toEqual([
            { permission: 'tasks.read', scope: 'department' },
            { permission: 'tasks.create' },
        ]);
        expect(roles.byId.get(view.id)?.systemKey).toBeNull();
    });

    it('rejects a taken name regardless of case and spaces', async () => {
        const { roles, useCase } = setup();
        await useCase.execute('a', { name: 'Sales', description: '', grants: [] });

        await expect(
            useCase.execute('a', { name: ' sALES ', description: '', grants: [] }),
        ).rejects.toBeInstanceOf(RoleNameTakenError);
        expect(roles.byId.size).toBe(1);
    });

    it('rejects an empty or too long name', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute('a', { name: '   ', description: '', grants: [] }),
        ).rejects.toBeInstanceOf(InvalidRoleNameError);
        await expect(
            useCase.execute('a', { name: 'x'.repeat(101), description: '', grants: [] }),
        ).rejects.toBeInstanceOf(InvalidRoleNameError);
    });

    it('rejects an unknown permission and a scope on an unscoped one', async () => {
        const { roles, useCase } = setup();
        await expect(
            useCase.execute('a', {
                name: 'r1',
                description: '',
                grants: [{ permission: 'tasks.fly' }],
            }),
        ).rejects.toBeInstanceOf(PermissionUnknownError);
        await expect(
            useCase.execute('a', {
                name: 'r2',
                description: '',
                grants: [{ permission: 'tasks.create', scope: 'own' }],
            }),
        ).rejects.toBeInstanceOf(PermissionScopeInvalidError);
        await expect(
            useCase.execute('a', {
                name: 'r3',
                description: '',
                grants: [{ permission: 'tasks.read', scope: 'galaxy' }],
            }),
        ).rejects.toBeInstanceOf(PermissionScopeInvalidError);
        expect(roles.byId.size).toBe(0);
    });

    it('publishes RoleChanged with ids, time and actor only', async () => {
        const { published, useCase } = setup();

        const view = await useCase.execute('admin-1', {
            name: 'r',
            description: 'secret',
            grants: [],
        });

        expect(published).toHaveLength(1);
        const [event] = published;
        expect(event).toBeInstanceOf(RoleChangedEvent);
        expect(event).toMatchObject({
            aggregateId: view.id,
            roleId: view.id,
            change: 'created',
            actorId: 'admin-1',
            changedAt: NOW.toISOString(),
        });
        expect(JSON.stringify(event)).not.toContain('secret');
    });

    it('does not publish when validation fails', async () => {
        const { published, useCase } = setup();
        await expect(
            useCase.execute('a', { name: '', description: '', grants: [] }),
        ).rejects.toBeInstanceOf(InvalidRoleNameError);
        expect(published).toHaveLength(0);
    });
});
