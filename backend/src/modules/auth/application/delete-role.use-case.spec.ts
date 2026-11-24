/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../shared/ddd';
import { AccessRole } from '../domain/access/access-role';
import {
    RoleInUseError,
    RoleNotFoundError,
    RoleSystemProtectedError,
} from '../domain/access/errors';
import { RoleName } from '../domain/access/role-name';
import { DeleteRoleUseCase } from './delete-role.use-case';
import { RoleAudit } from './role-audit';
import { FakeRoleQuery, FakeRoles, NOW, fakeClock, fakeTx } from './test-doubles';

function setup() {
    const roles = new FakeRoles();
    const published: DomainEvent[] = [];
    const events = {
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    };
    const useCase = new DeleteRoleUseCase(
        roles,
        new FakeRoleQuery(roles),
        fakeTx,
        new RoleAudit(events),
        fakeClock,
    );
    return { roles, published, useCase };
}

function custom(roles: FakeRoles, id: string) {
    roles.byId.set(
        id,
        AccessRole.create({ id, name: RoleName.of(id), description: '', grants: [], now: NOW }),
    );
}

describe('DeleteRoleUseCase', () => {
    it('deletes a free custom role and publishes RoleChanged(deleted)', async () => {
        const { roles, published, useCase } = setup();
        custom(roles, 'r1');

        await useCase.execute('adm', 'r1');

        expect(roles.byId.has('r1')).toBe(false);
        expect(published).toHaveLength(1);
        expect(published[0]).toMatchObject({ roleId: 'r1', change: 'deleted', actorId: 'adm' });
    });

    it('refuses an assigned role with the assignment count', async () => {
        const { roles, published, useCase } = setup();
        custom(roles, 'r1');
        roles.assignments.set('r1', 4);

        const error = await useCase.execute('adm', 'r1').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(RoleInUseError);
        expect((error as RoleInUseError).assignmentCount).toBe(4);
        expect(roles.byId.has('r1')).toBe(true);
        expect(published).toHaveLength(0);
    });

    it('refuses a system role', async () => {
        const { roles, useCase } = setup();
        roles.byId.set(
            'e',
            AccessRole.restore({
                id: 'e',
                name: RoleName.of('employee'),
                description: '',
                systemKey: 'employee',
                grants: [],
                createdAt: NOW,
                updatedAt: NOW,
            }),
        );

        await expect(useCase.execute('adm', 'e')).rejects.toBeInstanceOf(RoleSystemProtectedError);
        expect(roles.byId.has('e')).toBe(true);
    });

    it('throws RoleNotFoundError for an unknown role', async () => {
        const { useCase } = setup();
        await expect(useCase.execute('adm', 'nope')).rejects.toBeInstanceOf(RoleNotFoundError);
    });
});
