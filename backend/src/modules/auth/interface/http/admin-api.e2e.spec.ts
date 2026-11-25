import { Controller, Get } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { ActiveAdminGuard } from '../../application/active-admin-guard';
import { CreateDepartmentUseCase } from '../../application/create-department.use-case';
import { CreateEmployeeUseCase } from '../../application/create-employee.use-case';
import { DeleteDepartmentUseCase } from '../../application/delete-department.use-case';
import { DismissEmployeeUseCase } from '../../application/dismiss-employee.use-case';
import { GetEmployeeUseCase } from '../../application/get-employee.use-case';
import { ListDepartmentsUseCase } from '../../application/list-departments.use-case';
import { ListEmployeesUseCase } from '../../application/list-employees.use-case';
import { ProvisionEmployee } from '../../application/provision-employee';
import { CreateRoleUseCase } from '../../application/create-role.use-case';
import { DeleteRoleUseCase } from '../../application/delete-role.use-case';
import { GetRoleUseCase } from '../../application/get-role.use-case';
import { ListPermissionsUseCase } from '../../application/list-permissions.use-case';
import { ListRolesUseCase } from '../../application/list-roles.use-case';
import { RoleAudit } from '../../application/role-audit';
import { UpdateRoleUseCase } from '../../application/update-role.use-case';
import { ReplaceEmployeeRolesUseCase } from '../../application/replace-employee-roles.use-case';
import { RestoreEmployeeUseCase } from '../../application/restore-employee.use-case';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakeHierarchy,
    FakePasswordResetRequests,
    FakeProfiles,
    FakeRoleQuery,
    FakeRoles,
    FakeSessions,
    FakeUsers,
    fakeClock,
    fakeHasher,
    fakeTx,
    NOW,
} from '../../application/test-doubles';
import { UpdateDepartmentUseCase } from '../../application/update-department.use-case';
import { HierarchyQuery } from '../../domain/ports/hierarchy-query.port';
import { UpdateEmployeeProfileUseCase } from '../../application/update-employee-profile.use-case';
import { AuthSession } from '../../domain/auth-session';
import { Login } from '../../domain/login';
import { PasswordHash } from '../../domain/password-hash';
import { AdminLock } from '../../domain/ports/admin-lock.port';
import { AuthSessionRepository } from '../../domain/ports/auth-session-repository.port';
import { Clock } from '../../domain/ports/clock.port';
import { DepartmentRepository } from '../../domain/ports/department-repository.port';
import { EmployeeQuery } from '../../domain/ports/employee-query.port';
import { ResetEmployeePasswordUseCase } from '../../application/reset-employee-password.use-case';
import { PasswordResetRequestRepositoryPort } from '../../domain/ports/password-reset-request-repository.port';
import { PasswordGenerator } from '../../domain/ports/password-generator.port';
import { PasswordHasher } from '../../domain/ports/password-hasher.port';
import { UserProfileRepository } from '../../domain/ports/user-profile-repository.port';
import { UserRepository } from '../../domain/ports/user-repository.port';
import { AccessRole } from '../../domain/access/access-role';
import { RoleName } from '../../domain/access/role-name';
import { RoleQuery } from '../../domain/ports/role-query.port';
import { RoleRepository } from '../../domain/ports/role-repository.port';
import { DomainEventPublisherPort } from '../../../../shared/ddd';
import { type Role } from '../../domain/role';
import { User } from '../../domain/user';
import { RandomPasswordGenerator } from '../../infrastructure/random-password-generator';
import { AdminDepartmentsController } from './admin-departments.controller';
import { AdminEmployeesController } from './admin-employees.controller';
import { AdminRolesController } from './admin-roles.controller';
import { Roles } from './decorators';
import { type AdminHttpFixture, startAdminHttpFixture } from './testing/admin-http-fixture';

@Controller('developer-only')
class DeveloperOnlyController {
    @Get()
    @Roles('developer')
    get(): { ok: true } {
        return { ok: true };
    }
}

/** The administration API over HTTP: real guards, controllers and use cases on in-memory ports. */
describe('administration API (end to end)', () => {
    const users = new FakeUsers();
    const sessions = new FakeSessions();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const roles = new FakeRoles();
    const roleQuery = new FakeRoleQuery(roles, users);
    const ADMIN_ROLE_ID = randomUUID();
    const DEVELOPER_ROLE_ID = randomUUID();
    const EMPLOYEE_ROLE_ID = randomUUID();
    const SYSTEM_ROLE_IDS: Record<Role, string> = {
        admin: ADMIN_ROLE_ID,
        developer: DEVELOPER_ROLE_ID,
    };
    let fixture: AdminHttpFixture;

    function seedSystemRoles(): void {
        roles.byId.clear();
        for (const [id, name, systemKey] of [
            [ADMIN_ROLE_ID, 'Администратор', 'admin'],
            [DEVELOPER_ROLE_ID, 'Разработчик', 'developer'],
            [EMPLOYEE_ROLE_ID, 'Сотрудник', 'employee'],
        ] as const) {
            roles.byId.set(
                id,
                AccessRole.restore({
                    id,
                    name: RoleName.of(name),
                    description: '',
                    systemKey,
                    grants: [],
                    createdAt: NOW,
                    updatedAt: NOW,
                }),
            );
        }
    }

    beforeAll(async () => {
        users.adminRoleIds.add(ADMIN_ROLE_ID);
        seedSystemRoles();
        const query = new FakeEmployeeQuery(users, profiles, departments, roles);
        fixture = await startAdminHttpFixture({
            controllers: [
                AdminEmployeesController,
                AdminRolesController,
                AdminDepartmentsController,
                DeveloperOnlyController,
            ],
            providers: [
                { provide: UserRepository, useValue: users },
                { provide: AuthSessionRepository, useValue: sessions },
                { provide: UserProfileRepository, useValue: profiles },
                { provide: DepartmentRepository, useValue: departments },
                { provide: EmployeeQuery, useValue: query },
                { provide: RoleRepository, useValue: roles },
                { provide: RoleQuery, useValue: roleQuery },
                {
                    provide: DomainEventPublisherPort,
                    useValue: { publish: () => Promise.resolve() },
                },
                RoleAudit,
                CreateRoleUseCase,
                UpdateRoleUseCase,
                DeleteRoleUseCase,
                GetRoleUseCase,
                ListRolesUseCase,
                ListPermissionsUseCase,
                { provide: AdminLock, useClass: FakeAdminLock },
                { provide: TransactionRunnerPort, useValue: fakeTx },
                { provide: PasswordHasher, useValue: fakeHasher },
                { provide: PasswordGenerator, useClass: RandomPasswordGenerator },
                { provide: Clock, useValue: fakeClock },
                {
                    provide: PasswordResetRequestRepositoryPort,
                    useValue: new FakePasswordResetRequests(),
                },
                ResetEmployeePasswordUseCase,
                ActiveAdminGuard,
                ProvisionEmployee,
                ListEmployeesUseCase,
                GetEmployeeUseCase,
                CreateEmployeeUseCase,
                UpdateEmployeeProfileUseCase,
                { provide: HierarchyQuery, useValue: new FakeHierarchy() },
                ReplaceEmployeeRolesUseCase,
                DismissEmployeeUseCase,
                RestoreEmployeeUseCase,
                ListDepartmentsUseCase,
                CreateDepartmentUseCase,
                UpdateDepartmentUseCase,
                DeleteDepartmentUseCase,
            ],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        users.byId.clear();
        users.roles.clear();
        seedSystemRoles();
        sessions.byId.clear();
        profiles.byUserId.clear();
        departments.byId.clear();
    });

    function addUser(login: string, roles: Role[], active = true): string {
        const id = randomUUID();
        users.byId.set(
            id,
            User.restore({
                id,
                login: Login.of(login),
                passwordHash: PasswordHash.of('hash:old'),
                mustChangePassword: false,
                isActive: active,
                createdAt: NOW,
                passwordChangedAt: NOW,
                roleIds: roles.map((role) => SYSTEM_ROLE_IDS[role]),
            }),
        );
        return id;
    }

    const api = (
        method: string,
        path: string,
        options: { body?: unknown; as?: string; roles?: Role[] } = {},
    ): Promise<Response> =>
        fetch(`${fixture.base}${path}`, {
            method,
            headers: {
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
                ...fixture.bearer({ roles: options.roles ?? ['admin'], userId: options.as }),
            },
            ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        });

    async function createEmployee(
        body: Record<string, unknown>,
    ): Promise<{ id: string; temporaryPassword: string }> {
        const res = await api('POST', '/admin/employees', { body });
        expect(res.status).toBe(201);
        const json = (await res.json()) as { employee: { id: string }; temporaryPassword: string };
        return { id: json.employee.id, temporaryPassword: json.temporaryPassword };
    }

    describe('access', () => {
        it('answers 401 without a token and 403 to a developer-only token', async () => {
            expect((await fetch(`${fixture.base}/admin/employees`)).status).toBe(401);
            expect((await api('GET', '/admin/employees', { roles: ['developer'] })).status).toBe(
                403,
            );
            expect((await api('GET', '/admin/departments', { roles: ['developer'] })).status).toBe(
                403,
            );
        });

        it('admin without developer does not get developer rights, and vice versa', async () => {
            expect((await api('GET', '/developer-only', { roles: ['admin'] })).status).toBe(403);
            expect((await api('GET', '/developer-only', { roles: ['developer'] })).status).toBe(
                200,
            );
            expect((await api('GET', '/admin/employees', { roles: ['developer'] })).status).toBe(
                403,
            );
        });
    });

    describe('creation', () => {
        it('creates an active employee with a one-time temporary password', async () => {
            const created = await createEmployee({
                login: 'Ivanov',
                lastName: 'Иванов',
                firstName: 'Иван',
            });
            expect(created.temporaryPassword.length).toBeGreaterThanOrEqual(8);
            const user = users.byId.get(created.id);
            expect(user?.isActive).toBe(true);
            expect(user?.mustChangePassword).toBe(true);
            expect(user?.login.value).toBe('ivanov');
            // stored only as a hash
            expect(user?.passwordHash.value).toBe(`hash:${created.temporaryPassword}`);
        });

        it('does not return the password on the next GET of the card', async () => {
            const created = await createEmployee({
                login: 'ivanov',
                lastName: 'И',
                firstName: 'И',
            });
            const res = await api('GET', `/admin/employees/${created.id}`);
            const text = await res.text();
            expect(res.status).toBe(200);
            expect(text).not.toContain(created.temporaryPassword);
            expect(text).not.toMatch(/password/i);
            const list = await (await api('GET', '/admin/employees')).text();
            expect(list).not.toContain(created.temporaryPassword);
        });

        it('creates an employee with a department and roles', async () => {
            const department = (await (
                await api('POST', '/admin/departments', { body: { name: 'Колл-центр 1' } })
            ).json()) as { id: string };
            const created = await createEmployee({
                login: 'ivanov',
                lastName: 'Иванов',
                firstName: 'Иван',
                departmentId: department.id,
                roleIds: [DEVELOPER_ROLE_ID],
            });
            const card = (await (await api('GET', `/admin/employees/${created.id}`)).json()) as {
                department: { id: string; name: string };
                roles: { id: string; name: string }[];
            };
            expect(card.department).toEqual({ id: department.id, name: 'Колл-центр 1' });
            expect(card.roles).toEqual([{ id: DEVELOPER_ROLE_ID, name: 'Разработчик' }]);
        });

        it('answers 409 for a repeated login and a repeated email, creating nothing', async () => {
            await createEmployee({
                login: 'ivanov',
                lastName: 'И',
                firstName: 'И',
                email: 'a@example.com',
            });
            const sameLogin = await api('POST', '/admin/employees', {
                body: { login: 'IVANOV', lastName: 'П', firstName: 'П' },
            });
            expect(sameLogin.status).toBe(409);
            expect(await sameLogin.json()).toMatchObject({ code: 'LOGIN_TAKEN' });
            const sameEmail = await api('POST', '/admin/employees', {
                body: { login: 'petrov', lastName: 'П', firstName: 'П', email: 'A@example.com' },
            });
            expect(sameEmail.status).toBe(409);
            expect(await sameEmail.json()).toMatchObject({ code: 'EMAIL_TAKEN' });
            expect(users.byId.size).toBe(1);
        });

        it('answers 404 for an unknown department, creating nothing', async () => {
            const res = await api('POST', '/admin/employees', {
                body: { login: 'a', lastName: 'А', firstName: 'А', departmentId: randomUUID() },
            });
            expect(res.status).toBe(404);
            expect(users.byId.size).toBe(0);
        });

        it('answers 400 for blank names and role names instead of ids, 404 for an unknown role id, creating nothing', async () => {
            const noName = await api('POST', '/admin/employees', {
                body: { login: 'a', lastName: '  ', firstName: 'А' },
            });
            const badRole = await api('POST', '/admin/employees', {
                body: { login: 'a', lastName: 'А', firstName: 'А', roleIds: ['root'] },
            });
            const ghostRole = await api('POST', '/admin/employees', {
                body: { login: 'a', lastName: 'А', firstName: 'А', roleIds: [randomUUID()] },
            });
            expect(noName.status).toBe(400);
            expect(badRole.status).toBe(400);
            expect(ghostRole.status).toBe(404);
            expect(await ghostRole.json()).toMatchObject({ code: 'ROLE_NOT_FOUND' });
            expect(users.byId.size).toBe(0);
        });
    });

    describe('list and card', () => {
        it('searches, filters and pages with zero-based pages', async () => {
            const a = addUser('anna', []);
            addUser('boris', []);
            addUser('clara', [], false);
            profiles.byUserId.clear();
            const first = (await (await api('GET', '/admin/employees?limit=2&page=0')).json()) as {
                items: { id: string }[];
                total: number;
                page: number;
                limit: number;
            };
            expect(first).toMatchObject({ total: 3, page: 0, limit: 2 });
            expect(first.items).toHaveLength(2);
            const second = (await (await api('GET', '/admin/employees?limit=2&page=1')).json()) as {
                items: unknown[];
                page: number;
            };
            expect(second.items).toHaveLength(1);
            expect(second.page).toBe(1);

            const dismissed = (await (
                await api('GET', '/admin/employees?isActive=false')
            ).json()) as {
                items: { login: string }[];
            };
            expect(dismissed.items.map((i) => i.login)).toEqual(['clara']);
            const found = (await (await api('GET', '/admin/employees?search=ANN')).json()) as {
                items: { id: string }[];
            };
            expect(found.items.map((i) => i.id)).toEqual([a]);
        });

        it('answers 404 for an unknown card and 400 for bad parameters', async () => {
            expect((await api('GET', `/admin/employees/${randomUUID()}`)).status).toBe(404);
            expect((await api('GET', '/admin/employees?limit=101')).status).toBe(400);
            expect((await api('GET', `/admin/employees?search=${'a'.repeat(101)}`)).status).toBe(
                400,
            );
        });
    });

    describe('manager field in the input', () => {
        it('answers 400 for managerId on create and on edit, changing nothing', async () => {
            const created = await createEmployee({
                login: 'ivanov',
                lastName: 'Иванов',
                firstName: 'Иван',
            });
            const before = users.byId.size;

            const create = await api('POST', '/admin/employees', {
                body: {
                    login: 'petrov',
                    lastName: 'Петров',
                    firstName: 'Пётр',
                    managerId: randomUUID(),
                },
            });
            expect(create.status).toBe(400);
            expect(users.byId.size).toBe(before);

            const patch = await api('PATCH', `/admin/employees/${created.id}`, {
                body: { position: 'X', managerId: null },
            });
            expect(patch.status).toBe(400);
            expect(profiles.byUserId.get(created.id)?.position).toBeUndefined();
        });
    });

    describe('profile edit', () => {
        it('keeps what was not sent, clears what was sent empty, and never changes the login', async () => {
            const created = await createEmployee({
                login: 'ivanov',
                lastName: 'Иванов',
                firstName: 'Иван',
                position: 'Оператор',
                email: 'i@example.com',
            });
            const res = await api('PATCH', `/admin/employees/${created.id}`, {
                body: { login: 'hacker', email: '', position: 'Старший оператор' },
            });
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({
                login: 'ivanov',
                lastName: 'Иванов',
                firstName: 'Иван',
                email: null,
                position: 'Старший оператор',
            });
            expect(users.byId.get(created.id)?.login.value).toBe('ivanov');
        });

        it('edits a dismissed employee and answers 409 for an email of another one', async () => {
            const a = await createEmployee({
                login: 'a',
                lastName: 'А',
                firstName: 'А',
                email: 'a@example.com',
            });
            const b = await createEmployee({ login: 'b', lastName: 'Б', firstName: 'Б' });
            addUser('root', ['admin']);
            await api('POST', `/admin/employees/${b.id}/dismiss`);
            const taken = await api('PATCH', `/admin/employees/${b.id}`, {
                body: { email: 'A@example.com' },
            });
            expect(taken.status).toBe(409);
            expect(await taken.json()).toMatchObject({ code: 'EMAIL_TAKEN' });
            expect(profiles.byUserId.get(b.id)?.email).toBeUndefined();
            const ok = await api('PATCH', `/admin/employees/${b.id}`, { body: { position: 'X' } });
            expect(ok.status).toBe(200);
            expect(a).toBeDefined();
        });
    });

    describe('roles', () => {
        const OTHER_ACTOR = randomUUID();

        const createRole = async (name: string, grants: unknown[] = []): Promise<string> => {
            const res = await api('POST', '/admin/roles', {
                body: { name, description: '', grants },
            });
            expect(res.status).toBe(201);
            return ((await res.json()) as { id: string }).id;
        };

        it('creates a role, assigns it, then removes it; an empty set is allowed', async () => {
            addUser('root', ['admin']);
            const { id } = await createEmployee({ login: 'a', lastName: 'А', firstName: 'А' });
            const roleId = await createRole('Продажи', [
                { permission: 'tasks.read', scope: 'department' },
                { permission: 'tasks.create' },
            ]);

            const granted = await api('PUT', `/admin/employees/${id}/roles`, {
                body: { roleIds: [roleId] },
            });
            expect(granted.status).toBe(200);
            expect(await granted.json()).toMatchObject({
                roles: [{ id: roleId, name: 'Продажи' }],
            });
            const card = await api('GET', `/admin/employees/${id}`);
            expect(await card.json()).toMatchObject({ roles: [{ id: roleId, name: 'Продажи' }] });
            const list = (await (await api('GET', '/admin/employees')).json()) as {
                items: { id: string; roles: unknown[] }[];
            };
            expect(list.items.find((e) => e.id === id)?.roles).toEqual([
                { id: roleId, name: 'Продажи' },
            ]);
            const role = await api('GET', `/admin/roles/${roleId}`);
            expect(await role.json()).toMatchObject({ employeeCount: 1, permissionCount: 2 });

            const cleared = await api('PUT', `/admin/employees/${id}/roles`, {
                body: { roleIds: [] },
            });
            expect(await cleared.json()).toMatchObject({ roles: [] });
            expect(users.byId.get(id)?.roleIds).toEqual([]);
        });

        it('keeps a role assigned: deleting it answers 409 ROLE_IN_USE with the count, and works after removal', async () => {
            addUser('root', ['admin']);
            const { id } = await createEmployee({ login: 'a', lastName: 'А', firstName: 'А' });
            const roleId = await createRole('Временная');
            await api('PUT', `/admin/employees/${id}/roles`, { body: { roleIds: [roleId] } });

            const busy = await api('DELETE', `/admin/roles/${roleId}`);
            expect(busy.status).toBe(409);
            expect(await busy.json()).toMatchObject({ code: 'ROLE_IN_USE', assignmentCount: 1 });

            await api('PUT', `/admin/employees/${id}/roles`, { body: { roleIds: [] } });
            expect((await api('DELETE', `/admin/roles/${roleId}`)).status).toBe(204);
            expect((await api('GET', `/admin/roles/${roleId}`)).status).toBe(404);
        });

        it('answers 404 ROLE_NOT_FOUND for an unknown role id and leaves the roles unchanged', async () => {
            addUser('root', ['admin']);
            const roleId = await createRole('Продажи');
            const { id } = await createEmployee({
                login: 'a',
                lastName: 'А',
                firstName: 'А',
                roleIds: [roleId],
            });
            const res = await api('PUT', `/admin/employees/${id}/roles`, {
                body: { roleIds: [roleId, randomUUID()] },
            });
            expect(res.status).toBe(404);
            expect(await res.json()).toMatchObject({ code: 'ROLE_NOT_FOUND' });
            expect(users.byId.get(id)?.roleIds).toEqual([roleId]);
        });

        it('protects the system roles over the API and answers 409 for a repeated name', async () => {
            await createRole('Продажи');
            const repeated = await api('POST', '/admin/roles', {
                body: { name: ' продажи ', description: '', grants: [] },
            });
            expect(repeated.status).toBe(409);
            expect(await repeated.json()).toMatchObject({ code: 'ROLE_NAME_TAKEN' });
            const protectedAdmin = await api('PATCH', `/admin/roles/${ADMIN_ROLE_ID}`, {
                body: { grants: [] },
            });
            expect(protectedAdmin.status).toBe(409);
            expect(await protectedAdmin.json()).toMatchObject({ code: 'ROLE_SYSTEM_PROTECTED' });
            const del = await api('DELETE', `/admin/roles/${DEVELOPER_ROLE_ID}`);
            expect(del.status).toBe(409);
            const scope = await api('POST', '/admin/roles', {
                body: { name: 'Х', grants: [{ permission: 'tasks.create', scope: 'all' }] },
            });
            expect(scope.status).toBe(400);
            const unknown = await api('POST', '/admin/roles', {
                body: { name: 'Y', grants: [{ permission: 'tasks.fly' }] },
            });
            expect(unknown.status).toBe(400);
            expect(await unknown.json()).toMatchObject({ code: 'PERMISSION_UNKNOWN' });
        });

        it('serves the permission catalog and denies the role API to a non-admin', async () => {
            const catalog = (await (await api('GET', '/admin/permissions')).json()) as {
                permission: string;
            }[];
            expect(catalog.map((p) => p.permission)).toContain('tasks.read');
            expect((await api('GET', '/admin/roles', { roles: ['developer'] })).status).toBe(403);
            expect((await api('GET', '/admin/permissions', { roles: [] })).status).toBe(403);
        });

        it('a role revoked from the database stays valid in an issued token until it expires', async () => {
            const adminId = addUser('root', ['admin']);
            const second = addUser('second', ['admin']);
            // The token was issued while the user still was an admin.
            const stale = fixture.bearer({ roles: ['admin'], userId: second });
            const revoke = await api('PUT', `/admin/employees/${second}/roles`, {
                body: { roleIds: [] },
                as: adminId,
            });
            expect(revoke.status).toBe(200);
            expect(users.byId.get(second)?.roleIds).toEqual([]);
            const withOldToken = await fetch(`${fixture.base}/admin/employees`, { headers: stale });
            expect(withOldToken.status).toBe(200);
            // A token issued after the change carries no admin role.
            const fresh = await api('GET', '/admin/employees', { roles: [], as: second });
            expect(fresh.status).toBe(403);
        });

        it('answers 409 LAST_ADMIN when another admin removes the role of the only admin', async () => {
            const adminId = addUser('root', ['admin']);
            const res = await api('PUT', `/admin/employees/${adminId}/roles`, {
                body: { roleIds: [DEVELOPER_ROLE_ID] },
                as: OTHER_ACTOR,
            });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'LAST_ADMIN' });
            // The rollback itself needs a database; the in-memory runner does not undo writes.
        });

        it('forbids an admin to remove admin from himself even with other admins around', async () => {
            const first = addUser('first', ['admin']);
            addUser('second', ['admin']);
            const res = await api('PUT', `/admin/employees/${first}/roles`, {
                body: { roleIds: [] },
                as: first,
            });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'ADMIN_SELF_REMOVAL_FORBIDDEN' });
            expect(users.byId.get(first)?.roleIds).toEqual([ADMIN_ROLE_ID]);
        });

        it('lets one admin drop the role of another, then protects the remaining one', async () => {
            const first = addUser('first', ['admin']);
            const second = addUser('second', ['admin']);
            const drop = await api('PUT', `/admin/employees/${second}/roles`, {
                body: { roleIds: [] },
                as: first,
            });
            expect(drop.status).toBe(200);
            const last = await api('PUT', `/admin/employees/${first}/roles`, {
                body: { roleIds: [] },
                as: second,
            });
            expect(last.status).toBe(409);
            expect(await last.json()).toMatchObject({ code: 'LAST_ADMIN' });
        });

        it('counts a dismissed admin out: the remaining one cannot lose the role', async () => {
            const first = addUser('first', ['admin']);
            const second = addUser('second', ['admin']);
            expect((await api('POST', `/admin/employees/${second}/dismiss`)).status).toBe(200);
            const res = await api('PUT', `/admin/employees/${first}/roles`, {
                body: { roleIds: [] },
                as: OTHER_ACTOR,
            });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'LAST_ADMIN' });
        });
    });

    describe('dismiss and restore', () => {
        function addSession(userId: string): AuthSession {
            const session = AuthSession.start({
                id: randomUUID(),
                userId,
                now: NOW,
                firstToken: {
                    id: randomUUID(),
                    tokenHash: randomUUID(),
                    expiresAt: new Date(NOW.getTime() + 1e9),
                },
            });
            sessions.byId.set(session.id, session);
            return session;
        }

        it('dismisses, revokes all refresh sessions and is idempotent', async () => {
            addUser('root', ['admin']);
            const { id } = await createEmployee({ login: 'a', lastName: 'А', firstName: 'А' });
            const s1 = addSession(id);
            const s2 = addSession(id);
            const first = await api('POST', `/admin/employees/${id}/dismiss`);
            expect(first.status).toBe(200);
            expect(await first.json()).toMatchObject({ isActive: false });
            expect(s1.isRevoked()).toBe(true);
            expect(s2.isRevoked()).toBe(true);
            const again = await api('POST', `/admin/employees/${id}/dismiss`);
            expect(again.status).toBe(200);
            expect(await again.json()).toMatchObject({ isActive: false });
        });

        it('restores with the same password and profile and is idempotent', async () => {
            addUser('root', ['admin']);
            const { id } = await createEmployee({
                login: 'a',
                lastName: 'Иванов',
                firstName: 'Иван',
                position: 'Оператор',
            });
            const hash = users.byId.get(id)?.passwordHash.value;
            await api('POST', `/admin/employees/${id}/dismiss`);
            const restored = await api('POST', `/admin/employees/${id}/restore`);
            expect(restored.status).toBe(200);
            expect(await restored.json()).toMatchObject({
                isActive: true,
                lastName: 'Иванов',
                position: 'Оператор',
            });
            expect(users.byId.get(id)?.passwordHash.value).toBe(hash);
            expect((await api('POST', `/admin/employees/${id}/restore`)).status).toBe(200);
        });

        it('answers 409 LAST_ADMIN when dismissing the only active admin', async () => {
            const adminId = addUser('root', ['admin']);
            const res = await api('POST', `/admin/employees/${adminId}/dismiss`, { as: adminId });
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'LAST_ADMIN' });
        });

        it('answers 404 for an unknown employee', async () => {
            expect((await api('POST', `/admin/employees/${randomUUID()}/dismiss`)).status).toBe(
                404,
            );
            expect((await api('POST', `/admin/employees/${randomUUID()}/restore`)).status).toBe(
                404,
            );
        });
    });

    describe('departments', () => {
        it('creates, lists with counts and head, renames, clears the head and deletes an empty one', async () => {
            const head = await createEmployee({
                login: 'boss',
                lastName: 'Петров',
                firstName: 'Пётр',
            });
            const created = await api('POST', '/admin/departments', {
                body: { name: 'Колл-центр 1', headUserId: head.id },
            });
            expect(created.status).toBe(201);
            const department = (await created.json()) as { id: string };

            const list = (await (await api('GET', '/admin/departments')).json()) as unknown[];
            expect(list).toEqual([
                {
                    id: department.id,
                    name: 'Колл-центр 1',
                    parentId: null,
                    head: { id: head.id, fullName: 'Петров Пётр', isActive: true },
                    employeeCount: 0,
                },
            ]);

            const renamed = await api('PATCH', `/admin/departments/${department.id}`, {
                body: { name: 'Колл-центр 2' },
            });
            expect(await renamed.json()).toMatchObject({
                name: 'Колл-центр 2',
                head: { id: head.id },
            });
            const cleared = await api('PATCH', `/admin/departments/${department.id}`, {
                body: { headUserId: null },
            });
            expect(await cleared.json()).toMatchObject({ head: null });

            expect((await api('DELETE', `/admin/departments/${department.id}`)).status).toBe(204);
            expect(await (await api('GET', '/admin/departments')).json()).toEqual([]);
        });

        it('answers 409 for a repeated name and 404 for a missing head', async () => {
            await api('POST', '/admin/departments', { body: { name: 'Отдел' } });
            const dup = await api('POST', '/admin/departments', { body: { name: 'отдел' } });
            expect(dup.status).toBe(409);
            expect(await dup.json()).toMatchObject({ code: 'DEPARTMENT_NAME_TAKEN' });
            const missing = await api('POST', '/admin/departments', {
                body: { name: 'Другой', headUserId: randomUUID() },
            });
            expect(missing.status).toBe(404);
        });

        it('answers 409 DEPARTMENT_NOT_EMPTY, also for a dismissed member', async () => {
            addUser('root', ['admin']);
            const department = (await (
                await api('POST', '/admin/departments', { body: { name: 'Отдел' } })
            ).json()) as { id: string };
            const member = await createEmployee({
                login: 'a',
                lastName: 'А',
                firstName: 'А',
                departmentId: department.id,
            });
            await api('POST', `/admin/employees/${member.id}/dismiss`);
            const res = await api('DELETE', `/admin/departments/${department.id}`);
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'DEPARTMENT_NOT_EMPTY' });
            expect(departments.byId.has(department.id)).toBe(true);
        });

        it('answers 409 DEPARTMENT_HEAD_INACTIVE for a dismissed head, changing nothing', async () => {
            addUser('root', ['admin']);
            const gone = await createEmployee({ login: 'gone', lastName: 'Б', firstName: 'Б' });
            await api('POST', `/admin/employees/${gone.id}/dismiss`);

            const created = await api('POST', '/admin/departments', {
                body: { name: 'Отдел', headUserId: gone.id },
            });
            expect(created.status).toBe(409);
            expect(await created.json()).toMatchObject({ code: 'DEPARTMENT_HEAD_INACTIVE' });
            expect(departments.byId.size).toBe(0);

            const department = (await (
                await api('POST', '/admin/departments', { body: { name: 'Отдел' } })
            ).json()) as { id: string };
            const assigned = await api('PATCH', `/admin/departments/${department.id}`, {
                body: { headUserId: gone.id },
            });
            expect(assigned.status).toBe(409);
            expect(await assigned.json()).toMatchObject({ code: 'DEPARTMENT_HEAD_INACTIVE' });
            expect(departments.byId.get(department.id)?.headUserId).toBeUndefined();
        });

        it('answers 404 for an unknown department', async () => {
            expect((await api('DELETE', `/admin/departments/${randomUUID()}`)).status).toBe(404);
            expect(
                (await api('PATCH', `/admin/departments/${randomUUID()}`, { body: { name: 'X' } }))
                    .status,
            ).toBe(404);
        });
    });
});
