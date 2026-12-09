/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { AccessRole } from '../domain/access/access-role';
import { RoleNotFoundError } from '../domain/access/errors';
import { RoleName } from '../domain/access/role-name';
import { GetRoleUseCase } from './get-role.use-case';
import { ListPermissionsUseCase } from './list-permissions.use-case';
import { ListRolesUseCase } from './list-roles.use-case';
import { FakeRoleQuery, FakeRoles, NOW } from './test-doubles';

function setup() {
    const roles = new FakeRoles();
    for (const [id, name, grants] of [
        ['b', 'Beta', [{ permission: 'tasks.create' as const }]],
        [
            'a',
            'Alpha',
            [
                { permission: 'tasks.read' as const, scope: 'own' as const },
                { permission: 'tasks.create' as const },
            ],
        ],
    ] as const) {
        roles.byId.set(
            id,
            AccessRole.create({
                id,
                name: RoleName.of(name),
                description: `${name} desc`,
                grants,
                now: NOW,
            }),
        );
    }
    roles.assignments.set('a', 5);
    return { roles, query: new FakeRoleQuery(roles) };
}

describe('GetRoleUseCase', () => {
    it('returns the role with its grants and assignment count', async () => {
        const { roles, query } = setup();

        const view = await new GetRoleUseCase(roles, query).execute('a');

        expect(view).toEqual({
            id: 'a',
            name: 'Alpha',
            description: 'Alpha desc',
            system: false,
            grants: [{ permission: 'tasks.read', scope: 'own' }, { permission: 'tasks.create' }],
            permissionCount: 2,
            employeeCount: 5,
        });
    });

    it('throws RoleNotFoundError for an unknown id', async () => {
        const { roles, query } = setup();
        await expect(new GetRoleUseCase(roles, query).execute('zz')).rejects.toBeInstanceOf(
            RoleNotFoundError,
        );
    });
});

describe('ListRolesUseCase', () => {
    it('lists roles ordered by name with permission and employee counts', async () => {
        const { query } = setup();

        const views = await new ListRolesUseCase(query).execute();

        expect(views.map((v) => [v.name, v.permissionCount, v.employeeCount])).toEqual([
            ['Alpha', 2, 5],
            ['Beta', 1, 0],
        ]);
    });
});

describe('ListPermissionsUseCase', () => {
    it('returns the catalog with descriptions and allowed scopes', () => {
        const entries = new ListPermissionsUseCase().execute();

        expect(entries.map((e) => e.permission)).toEqual([
            'tasks.read',
            'tasks.update',
            'tasks.delete',
            'tasks.create',
            'transcripts.read',
            'transcripts.update',
            'site_monitor.read',
            'catalog.edit',
            'recruiting.screen',
        ]);
        const read = entries.find((e) => e.permission === 'tasks.read');
        expect(read?.scoped).toBe(true);
        expect(read?.scopes).toEqual(['own', 'department', 'subordinates', 'all']);
        expect(read?.description).not.toBe('');
        const create = entries.find((e) => e.permission === 'tasks.create');
        expect(create).toMatchObject({ scoped: false, scopes: [] });
    });
});
