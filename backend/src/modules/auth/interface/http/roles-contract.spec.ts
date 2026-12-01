import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CurrentUser } from '../../application/get-current-user.use-case';
import { PermissionCatalog } from '../../domain/access/permission-catalog';
import type { EmployeeView } from '../../domain/employee-view';
import type { RoleView } from '../../domain/role-view';
import { currentUserResponseSchema } from './auth.schemas';
import { toEmployeeResponse, toRoleResponse } from './admin.schemas';

// Контракт фронт—бэк для ролей и прав: фикстуры лежат в портале (UPDATE_CONTRACT=1 перезаписывает),
// портал разбирает их своими Zod-схемами.
const DIR = resolve(process.cwd(), '../portal/src/test/contract');
const FILES = {
    roles: resolve(DIR, 'roles-responses.json'),
    catalog: resolve(DIR, 'permissions-catalog-response.json'),
    employee: resolve(DIR, 'employee-roles-manager-response.json'),
    me: resolve(DIR, 'me-response.json'),
};

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const DEVELOPER_ID = '00000000-0000-4000-8000-000000000002';
const CUSTOM_ID = 'f1d2d2f9-24e1-4f6a-9a8c-4a52f3a5b7c1';

const adminRole: RoleView = {
    id: ADMIN_ID,
    name: 'Администратор',
    description: 'Полный доступ',
    system: true,
    grants: [
        { permission: 'tasks.create' },
        { permission: 'tasks.read', scope: 'all' },
        { permission: 'tasks.update', scope: 'all' },
        { permission: 'tasks.delete', scope: 'all' },
        { permission: 'transcripts.read', scope: 'all' },
        { permission: 'transcripts.update', scope: 'all' },
    ],
    permissionCount: 6,
    employeeCount: 2,
};
const customRole: RoleView = {
    id: CUSTOM_ID,
    name: 'Руководитель отдела',
    description: 'Видит задачи подчинённых',
    system: false,
    grants: [
        { permission: 'tasks.create' },
        { permission: 'tasks.read', scope: 'subordinates' },
        { permission: 'transcripts.read', scope: 'department' },
    ],
    permissionCount: 3,
    employeeCount: 0,
};
const emptyRole: RoleView = {
    id: DEVELOPER_ID,
    name: 'Наблюдатель',
    description: '',
    system: false,
    grants: [],
    permissionCount: 0,
    employeeCount: 5,
};

const employee: EmployeeView = {
    id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e01',
    login: 'ivanov',
    isActive: true,
    mustChangePassword: false,
    fullName: 'Иванов Иван Иванович',
    lastName: 'Иванов',
    firstName: 'Иван',
    middleName: 'Иванович',
    position: 'Разработчик',
    email: 'ivanov@example.com',
    scrmEmployeeId: null,
    department: { id: 'dev', name: 'Разработка' },
    roles: [
        { id: ADMIN_ID, name: 'Администратор' },
        { id: CUSTOM_ID, name: 'Руководитель отдела' },
    ],
    managerId: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e09',
    manager: { id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e09', fullName: 'Петров Пётр Петрович' },
};
const employeeWithoutManager: EmployeeView = {
    ...employee,
    id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e02',
    login: 'petrov',
    roles: [],
    managerId: null,
    manager: null,
};

const me: CurrentUser = {
    id: employee.id,
    login: 'ivanov',
    mustChangePassword: false,
    roles: ['admin'],
    permissions: [
        { permission: 'tasks.create' },
        { permission: 'tasks.read', scope: 'subordinates' },
        { permission: 'transcripts.read', scope: 'own' },
    ],
    fullName: 'Иванов Иван Иванович',
    lastName: 'Иванов',
    firstName: 'Иван',
    middleName: 'Иванович',
    position: 'Разработчик',
    department: { id: 'dev', name: 'Разработка' },
};

function wire(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value));
}

const actual = {
    roles: wire({
        list: [adminRole, customRole, emptyRole].map(toRoleResponse),
        created: toRoleResponse(customRole),
        updated: toRoleResponse({ ...customRole, grants: [], permissionCount: 0 }),
    }),
    catalog: wire(PermissionCatalog.entries()),
    employee: wire({
        withRolesAndManager: toEmployeeResponse(employee),
        withoutRolesAndManager: toEmployeeResponse(employeeWithoutManager),
    }),
    me: wire(me),
};

if (process.env.UPDATE_CONTRACT === '1') {
    for (const key of Object.keys(FILES) as (keyof typeof FILES)[]) {
        writeFileSync(FILES[key], `${JSON.stringify(actual[key], null, 2)}\n`);
    }
}

describe('roles contract fixtures', () => {
    it.each(Object.keys(FILES) as (keyof typeof FILES)[])(
        'portal fixture %s equals the real backend responses',
        (key) => {
            expect(existsSync(FILES[key])).toBe(true);
            expect(JSON.parse(readFileSync(FILES[key], 'utf8'))).toEqual(actual[key]);
        },
    );

    it('a role covers scoped, unscoped and empty grants; the scope key is absent when unscoped', () => {
        const { list } = actual.roles as { list: { grants: Record<string, unknown>[] }[] };
        expect(list[1]?.grants[0]).toEqual({ permission: 'tasks.create' });
        expect(list[1]?.grants[1]).toEqual({ permission: 'tasks.read', scope: 'subordinates' });
        expect(list[2]?.grants).toEqual([]);
    });

    it('the catalog lists every permission with its allowed scopes', () => {
        const catalog = actual.catalog as {
            permission: string;
            scoped: boolean;
            scopes: string[];
        }[];
        expect(catalog.map((entry) => entry.permission)).toContain('tasks.create');
        expect(catalog.find((entry) => entry.permission === 'tasks.create')).toMatchObject({
            scoped: false,
            scopes: [],
        });
        expect(catalog.find((entry) => entry.permission === 'tasks.read')?.scopes).toContain('all');
        expect(catalog.find((entry) => entry.permission === 'site_monitor.read')).toMatchObject({
            scoped: false,
            scopes: [],
        });
    });

    it('the employee card carries roles {id, name}, managerId and the manager name', () => {
        const { withRolesAndManager, withoutRolesAndManager } = actual.employee as Record<
            string,
            { roles: unknown[]; managerId: string | null; manager: unknown }
        >;
        expect(withRolesAndManager.roles).toEqual([
            { id: ADMIN_ID, name: 'Администратор' },
            { id: CUSTOM_ID, name: 'Руководитель отдела' },
        ]);
        expect(withRolesAndManager.manager).toEqual({
            id: withRolesAndManager.managerId,
            fullName: 'Петров Пётр Петрович',
        });
        expect(withoutRolesAndManager).toMatchObject({ roles: [], managerId: null, manager: null });
    });

    it('/auth/me carries permissions as pairs and matches the response schema', () => {
        expect(currentUserResponseSchema.parse(actual.me)).toEqual(actual.me);
        const { permissions } = actual.me as { permissions: Record<string, unknown>[] };
        expect(permissions[0]).toEqual({ permission: 'tasks.create' });
        expect(permissions[1]).toEqual({ permission: 'tasks.read', scope: 'subordinates' });
    });
});
