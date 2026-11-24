import { describe, expect, it } from 'vitest';
import { AccessRole } from '../domain/access/access-role';
import type { PermissionGrant } from '../domain/access/permission-grant';
import { RoleName } from '../domain/access/role-name';
import { EMPLOYEE_ROLE_ID } from '../domain/access/system-roles';
import { Department } from '../domain/department';
import { DepartmentName } from '../domain/department-name';
import { Email } from '../domain/email';
import { EmployeeProfile } from '../domain/employee-profile';
import { InvalidCredentialsError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PersonName } from '../domain/person-name';
import { User } from '../domain/user';
import { AccessScopeResolver } from './access-scope-resolver';
import { GetCurrentUserUseCase } from './get-current-user.use-case';
import {
    FakeDepartments,
    FakeEmployeeQuery,
    FakeHierarchy,
    FakeProfiles,
    FakeRoles,
    FakeUsers,
    NOW,
} from './test-doubles';

function accessRole(id: string, name: string, grants: PermissionGrant[]): AccessRole {
    return AccessRole.restore({
        id,
        name: RoleName.of(name),
        description: '',
        systemKey: null,
        grants,
        createdAt: NOW,
        updatedAt: NOW,
    });
}

function setup(): {
    useCase: GetCurrentUserUseCase;
    users: FakeUsers;
    profiles: FakeProfiles;
    departments: FakeDepartments;
    roles: FakeRoles;
} {
    const users = new FakeUsers();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    users.byId.set(
        'u1',
        User.restore({
            id: 'u1',
            login: Login.of('ivan'),
            passwordHash: PasswordHash.of('h'),
            mustChangePassword: false,
            isActive: true,
            createdAt: NOW,
            passwordChangedAt: NOW,
        }),
    );
    const query = new FakeEmployeeQuery(users, profiles, departments);
    const roles = new FakeRoles();
    roles.byId.set(
        EMPLOYEE_ROLE_ID,
        AccessRole.restore({
            id: EMPLOYEE_ROLE_ID,
            name: RoleName.of('Сотрудник'),
            description: '',
            systemKey: 'employee',
            grants: [{ permission: 'tasks.create' }, { permission: 'tasks.read', scope: 'own' }],
            createdAt: NOW,
            updatedAt: NOW,
        }),
    );
    const access = new AccessScopeResolver(users, roles, new FakeHierarchy(profiles));
    return {
        useCase: new GetCurrentUserUseCase(users, query, access),
        users,
        profiles,
        departments,
        roles,
    };
}

function addDepartment(departments: FakeDepartments, id: string, name: string): void {
    departments.byId.set(id, Department.restore({ id, name: DepartmentName.of(name) }));
}

function profileOf(departmentId?: string): EmployeeProfile {
    return EmployeeProfile.create({
        userId: 'u1',
        name: PersonName.of({ lastName: 'Иванов', firstName: 'Иван', middleName: 'Петрович' }),
        departmentId,
        position: 'Аналитик',
        email: Email.of('ivan@example.com'),
        scrmEmployeeId: 'scrm-1',
    });
}

const EMPLOYEE_PERMISSIONS = [
    { permission: 'tasks.create' },
    { permission: 'tasks.read', scope: 'own' },
];

describe('GetCurrentUserUseCase', () => {
    it('returns the effective permissions: the implicit employee role plus assigned roles', async () => {
        const { useCase, users, roles } = setup();
        roles.byId.set(
            'r-boss',
            accessRole('r-boss', 'Руководитель', [
                { permission: 'tasks.read', scope: 'subordinates' },
                { permission: 'transcripts.read', scope: 'all' },
            ]),
        );
        users.byId.get('u1')?.replaceRoleIds(['r-boss']);

        const { permissions } = await useCase.execute('u1', []);

        expect(permissions).toEqual(
            expect.arrayContaining([
                { permission: 'tasks.create' },
                { permission: 'tasks.read', scope: 'subordinates' },
                { permission: 'transcripts.read', scope: 'all' },
            ]),
        );
        expect(permissions).not.toContainEqual({ permission: 'tasks.read', scope: 'own' });
    });

    it('reflects a role removed after the token was issued', async () => {
        const { useCase, users, roles } = setup();
        roles.byId.set(
            'r-boss',
            accessRole('r-boss', 'Руководитель', [{ permission: 'tasks.read', scope: 'all' }]),
        );
        users.byId.get('u1')?.replaceRoleIds(['r-boss']);
        expect((await useCase.execute('u1', ['developer'])).permissions).toContainEqual({
            permission: 'tasks.read',
            scope: 'all',
        });

        users.byId.get('u1')?.replaceRoleIds([]);
        const after = await useCase.execute('u1', ['developer']);

        expect(after.permissions).toEqual(EMPLOYEE_PERMISSIONS);
        expect(after.roles).toEqual(['developer']);
    });

    it('returns the roles taken from the token claims', async () => {
        const { useCase } = setup();

        const profile = await useCase.execute('u1', ['developer']);

        expect(profile.roles).toEqual(['developer']);
        expect(profile).toMatchObject({ id: 'u1', login: 'ivan', mustChangePassword: false });
    });

    it('returns an empty list for a user without roles', async () => {
        const { useCase } = setup();

        expect((await useCase.execute('u1', [])).roles).toEqual([]);
    });

    it('does not read roles from the database', async () => {
        const { useCase, users } = setup();
        users.roles.set('u1', ['developer']);

        const profile = await useCase.execute('u1', []);

        expect(profile.roles).toEqual([]);
        expect(users.findRoles).not.toHaveBeenCalled();
    });

    it('returns the full name, name parts, position and department', async () => {
        const { useCase, profiles, departments } = setup();
        addDepartment(departments, 'd1', 'Разработка');
        profiles.byUserId.set('u1', profileOf('d1'));

        const profile = await useCase.execute('u1', []);

        expect(profile).toEqual({
            id: 'u1',
            login: 'ivan',
            mustChangePassword: false,
            roles: [],
            permissions: EMPLOYEE_PERMISSIONS,
            fullName: 'Иванов Иван Петрович',
            lastName: 'Иванов',
            firstName: 'Иван',
            middleName: 'Петрович',
            position: 'Аналитик',
            department: { id: 'd1', name: 'Разработка' },
        });
    });

    it('uses the login as the full name for a user without a profile', async () => {
        const { useCase } = setup();

        const profile = await useCase.execute('u1', []);

        expect(profile).toMatchObject({
            fullName: 'ivan',
            lastName: null,
            firstName: null,
            middleName: null,
            position: null,
            department: null,
        });
    });

    it('returns an empty department for a user without one', async () => {
        const { useCase, profiles } = setup();
        profiles.byUserId.set('u1', profileOf());

        expect((await useCase.execute('u1', [])).department).toBeNull();
    });

    it('shows a changed profile on the next call without signing in again', async () => {
        const { useCase, profiles, departments } = setup();
        addDepartment(departments, 'd1', 'Разработка');
        addDepartment(departments, 'd2', 'Продажи');
        profiles.byUserId.set('u1', profileOf('d1'));
        await useCase.execute('u1', []);

        const stored = profiles.byUserId.get('u1');
        stored?.applyPatch({ departmentId: 'd2', lastName: 'Сидоров' });
        const profile = await useCase.execute('u1', []);

        expect(profile.department).toEqual({ id: 'd2', name: 'Продажи' });
        expect(profile.lastName).toBe('Сидоров');
        expect(profile.fullName).toBe('Сидоров Иван Петрович');
    });

    it('does not return the email or the SCRM id', async () => {
        const { useCase, profiles } = setup();
        profiles.byUserId.set('u1', profileOf());

        const profile = await useCase.execute('u1', []);

        expect(profile).not.toHaveProperty('email');
        expect(profile).not.toHaveProperty('scrmEmployeeId');
    });

    it('rejects an inactive or missing user', async () => {
        const { useCase } = setup();

        await expect(useCase.execute('missing', [])).rejects.toBeInstanceOf(
            InvalidCredentialsError,
        );
    });
});
