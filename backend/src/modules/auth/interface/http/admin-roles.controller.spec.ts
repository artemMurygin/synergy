import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateRoleUseCase } from '../../application/create-role.use-case';
import { DeleteRoleUseCase } from '../../application/delete-role.use-case';
import { GetRoleUseCase } from '../../application/get-role.use-case';
import { ListPermissionsUseCase } from '../../application/list-permissions.use-case';
import { ListRolesUseCase } from '../../application/list-roles.use-case';
import { UpdateRoleUseCase } from '../../application/update-role.use-case';
import {
    PermissionScopeInvalidError,
    PermissionUnknownError,
    RoleInUseError,
    RoleNameTakenError,
    RoleNotFoundError,
    RoleSystemProtectedError,
} from '../../domain/access/errors';
import { PermissionCatalog } from '../../domain/access/permission-catalog';
import type { RoleView } from '../../domain/role-view';
import { AdminRolesController } from './admin-roles.controller';
import {
    ADMIN_USER_ID,
    type AdminHttpFixture,
    startAdminHttpFixture,
} from './testing/admin-http-fixture';

const useCases = {
    list: { execute: vi.fn() },
    get: { execute: vi.fn() },
    create: { execute: vi.fn() },
    update: { execute: vi.fn() },
    remove: { execute: vi.fn() },
    permissions: { execute: vi.fn() },
};

const ID = randomUUID();

function view(overrides: Partial<RoleView> = {}): RoleView {
    return {
        id: ID,
        name: 'Продажи',
        description: 'Менеджеры',
        system: false,
        grants: [{ permission: 'tasks.read', scope: 'department' }, { permission: 'tasks.create' }],
        permissionCount: 2,
        employeeCount: 4,
        ...overrides,
    };
}

describe('AdminRolesController', () => {
    let fixture: AdminHttpFixture;

    beforeAll(async () => {
        fixture = await startAdminHttpFixture({
            controllers: [AdminRolesController],
            providers: [
                { provide: ListRolesUseCase, useValue: useCases.list },
                { provide: GetRoleUseCase, useValue: useCases.get },
                { provide: CreateRoleUseCase, useValue: useCases.create },
                { provide: UpdateRoleUseCase, useValue: useCases.update },
                { provide: DeleteRoleUseCase, useValue: useCases.remove },
                { provide: ListPermissionsUseCase, useValue: useCases.permissions },
            ],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        vi.resetAllMocks();
        useCases.list.execute.mockResolvedValue([view()]);
        useCases.get.execute.mockResolvedValue(view());
        useCases.create.execute.mockResolvedValue(view({ employeeCount: 0 }));
        useCases.update.execute.mockResolvedValue(view());
        useCases.remove.execute.mockResolvedValue(undefined);
        useCases.permissions.execute.mockReturnValue(PermissionCatalog.entries());
    });

    const call = (
        method: string,
        path: string,
        options: { body?: unknown; headers?: Record<string, string> } = {},
    ): Promise<Response> =>
        fetch(`${fixture.base}/admin${path}`, {
            method,
            headers: {
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
                ...(options.headers ?? fixture.bearer()),
            },
            ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        });

    describe('access', () => {
        const routes: [string, string, unknown?][] = [
            ['GET', '/roles'],
            ['POST', '/roles', { name: 'Роль', description: '', grants: [] }],
            ['GET', `/roles/${ID}`],
            ['PATCH', `/roles/${ID}`, { name: 'Роль' }],
            ['DELETE', `/roles/${ID}`],
            ['GET', '/permissions'],
        ];

        it.each(routes)('%s %s answers 401 without a token', async (method, path, body) => {
            expect((await call(method, path, { body, headers: {} })).status).toBe(401);
        });

        it.each(routes)('%s %s answers 403 without admin', async (method, path, body) => {
            const res = await call(method, path, {
                body,
                headers: fixture.bearer({ roles: ['developer'] }),
            });
            expect(res.status).toBe(403);
        });

        it('never reaches a use case when access is denied', async () => {
            await call('DELETE', `/roles/${ID}`, {
                headers: fixture.bearer({ roles: ['developer'] }),
            });
            expect(Object.values(useCases).every((u) => u.execute.mock.calls.length === 0)).toBe(
                true,
            );
        });
    });

    describe('GET /admin/roles', () => {
        it('returns the roles with grants and counters', async () => {
            const res = await call('GET', '/roles');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual([
                {
                    id: ID,
                    name: 'Продажи',
                    description: 'Менеджеры',
                    system: false,
                    grants: [
                        { permission: 'tasks.read', scope: 'department' },
                        { permission: 'tasks.create' },
                    ],
                    permissionCount: 2,
                    employeeCount: 4,
                },
            ]);
        });
    });

    describe('GET /admin/roles/:id', () => {
        it('returns the role', async () => {
            const res = await call('GET', `/roles/${ID}`);
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({ id: ID, name: 'Продажи' });
            expect(useCases.get.execute).toHaveBeenCalledWith(ID);
        });

        it('answers 404 ROLE_NOT_FOUND for an unknown role', async () => {
            useCases.get.execute.mockRejectedValue(new RoleNotFoundError());
            const res = await call('GET', `/roles/${ID}`);
            expect(res.status).toBe(404);
            expect(await res.json()).toMatchObject({ code: 'ROLE_NOT_FOUND' });
        });

        it('answers 400 for a malformed id', async () => {
            expect((await call('GET', '/roles/not-a-uuid')).status).toBe(400);
        });
    });

    describe('POST /admin/roles', () => {
        const body = {
            name: '  Продажи ',
            description: 'Менеджеры',
            grants: [
                { permission: 'tasks.read', scope: 'department' },
                { permission: 'tasks.create' },
            ],
        };

        it('answers 201 with the created role and passes the actor and the trimmed input', async () => {
            const res = await call('POST', '/roles', { body });
            expect(res.status).toBe(201);
            expect(await res.json()).toMatchObject({ id: ID, system: false, employeeCount: 0 });
            expect(useCases.create.execute).toHaveBeenCalledWith(ADMIN_USER_ID, {
                name: 'Продажи',
                description: 'Менеджеры',
                grants: body.grants,
            });
        });

        it('defaults the description to an empty string and grants to none', async () => {
            await call('POST', '/roles', { body: { name: 'Роль' } });
            expect(useCases.create.execute).toHaveBeenCalledWith(ADMIN_USER_ID, {
                name: 'Роль',
                description: '',
                grants: [],
            });
        });

        it.each([
            ['an empty name', { name: '   ' }],
            ['a too long name', { name: 'я'.repeat(101) }],
            ['a missing name', { description: 'x' }],
            ['a non-array grants', { name: 'Роль', grants: 'tasks.read' }],
            ['a grant without permission', { name: 'Роль', grants: [{ scope: 'all' }] }],
        ])('answers 400 for %s', async (_label, bad) => {
            expect((await call('POST', '/roles', { body: bad })).status).toBe(400);
            expect(useCases.create.execute).not.toHaveBeenCalled();
        });

        it('answers 409 ROLE_NAME_TAKEN', async () => {
            useCases.create.execute.mockRejectedValue(new RoleNameTakenError());
            const res = await call('POST', '/roles', { body });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'ROLE_NAME_TAKEN' });
        });

        it('answers 400 PERMISSION_UNKNOWN for a permission outside the catalog', async () => {
            useCases.create.execute.mockRejectedValue(new PermissionUnknownError('tasks.fly'));
            const res = await call('POST', '/roles', { body });
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ code: 'PERMISSION_UNKNOWN' });
        });

        it('answers 400 PERMISSION_SCOPE_INVALID for a scope the permission does not take', async () => {
            useCases.create.execute.mockRejectedValue(
                new PermissionScopeInvalidError('tasks.create does not take a scope'),
            );
            const res = await call('POST', '/roles', { body });
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ code: 'PERMISSION_SCOPE_INVALID' });
        });
    });

    describe('PATCH /admin/roles/:id', () => {
        it('passes only the given fields and replaces the grants as a whole', async () => {
            const grants = [{ permission: 'tasks.read', scope: 'all' }];
            const res = await call('PATCH', `/roles/${ID}`, { body: { grants } });
            expect(res.status).toBe(200);
            expect(useCases.update.execute).toHaveBeenCalledWith(ADMIN_USER_ID, ID, { grants });
        });

        it('passes name and description', async () => {
            await call('PATCH', `/roles/${ID}`, { body: { name: 'Новая', description: 'Д' } });
            expect(useCases.update.execute).toHaveBeenCalledWith(ADMIN_USER_ID, ID, {
                name: 'Новая',
                description: 'Д',
            });
        });

        it('answers 400 for an empty name', async () => {
            expect((await call('PATCH', `/roles/${ID}`, { body: { name: ' ' } })).status).toBe(400);
        });

        it('answers 404 ROLE_NOT_FOUND', async () => {
            useCases.update.execute.mockRejectedValue(new RoleNotFoundError());
            expect((await call('PATCH', `/roles/${ID}`, { body: { name: 'Н' } })).status).toBe(404);
        });

        it('answers 409 ROLE_SYSTEM_PROTECTED for the admin role', async () => {
            useCases.update.execute.mockRejectedValue(new RoleSystemProtectedError());
            const res = await call('PATCH', `/roles/${ID}`, { body: { name: 'Н' } });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'ROLE_SYSTEM_PROTECTED' });
        });

        it('answers 409 ROLE_NAME_TAKEN', async () => {
            useCases.update.execute.mockRejectedValue(new RoleNameTakenError());
            expect((await call('PATCH', `/roles/${ID}`, { body: { name: 'Н' } })).status).toBe(409);
        });
    });

    describe('DELETE /admin/roles/:id', () => {
        it('answers 204', async () => {
            const res = await call('DELETE', `/roles/${ID}`);
            expect(res.status).toBe(204);
            expect(useCases.remove.execute).toHaveBeenCalledWith(ADMIN_USER_ID, ID);
        });

        it('answers 404 ROLE_NOT_FOUND', async () => {
            useCases.remove.execute.mockRejectedValue(new RoleNotFoundError());
            expect((await call('DELETE', `/roles/${ID}`)).status).toBe(404);
        });

        it('answers 409 ROLE_IN_USE with the number of assignments', async () => {
            useCases.remove.execute.mockRejectedValue(new RoleInUseError(3));
            const res = await call('DELETE', `/roles/${ID}`);
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'ROLE_IN_USE', assignmentCount: 3 });
        });

        it('answers 409 ROLE_SYSTEM_PROTECTED for a system role', async () => {
            useCases.remove.execute.mockRejectedValue(new RoleSystemProtectedError());
            const res = await call('DELETE', `/roles/${ID}`);
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'ROLE_SYSTEM_PROTECTED' });
        });
    });

    describe('GET /admin/permissions', () => {
        it('returns the catalog with descriptions and allowed scopes', async () => {
            const res = await call('GET', '/permissions');
            expect(res.status).toBe(200);
            const body = (await res.json()) as {
                permission: string;
                description: string;
                scoped: boolean;
                scopes: string[];
            }[];
            expect(body.map((p) => p.permission)).toEqual([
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
            const create = body.find((p) => p.permission === 'tasks.create');
            expect(create).toMatchObject({ scoped: false, scopes: [] });
            const read = body.find((p) => p.permission === 'tasks.read');
            expect(read).toMatchObject({
                scoped: true,
                scopes: ['own', 'department', 'subordinates', 'all'],
            });
            expect(typeof read?.description).toBe('string');
        });
    });
});
