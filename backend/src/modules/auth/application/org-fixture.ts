import { Department } from '../domain/department';
import { DepartmentName } from '../domain/department-name';
import { EmployeeProfile } from '../domain/employee-profile';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PersonName } from '../domain/person-name';
import type { OrgDepartmentNode } from '../domain/org/org-structure-view';
import { User } from '../domain/user';
import {
    FakeDepartments,
    FakeEmployeeQuery,
    FakeOrgStructureReader,
    FakeProfiles,
    FakeUsers,
    NOW,
} from './test-doubles';

export interface OrgFixture {
    query: FakeEmployeeQuery;
    reader: FakeOrgStructureReader;
    departments: FakeDepartments;
    addDepartment: (id: string, name: string, parentId?: string, headUserId?: string) => void;
    addUser: (id: string, lastName: string, departmentId?: string) => void;
}

export function orgFixture(): OrgFixture {
    const users = new FakeUsers();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const reader = new FakeOrgStructureReader();
    const query = new FakeEmployeeQuery(users, profiles, departments);
    return {
        query,
        reader,
        departments,
        addDepartment(id, name, parentId, headUserId) {
            departments.byId.set(
                id,
                Department.restore({ id, name: DepartmentName.of(name), parentId, headUserId }),
            );
            reader.knownDepartmentIds.add(id);
        },
        addUser(id, lastName, departmentId) {
            users.byId.set(
                id,
                User.restore({
                    id,
                    login: Login.of(id),
                    passwordHash: PasswordHash.of('h'),
                    mustChangePassword: false,
                    isActive: true,
                    createdAt: NOW,
                    passwordChangedAt: NOW,
                }),
            );
            profiles.byUserId.set(
                id,
                EmployeeProfile.create({
                    userId: id,
                    name: PersonName.of({ lastName, firstName: 'Иван' }),
                    departmentId,
                    position: 'Менеджер',
                }),
            );
            const department =
                departmentId === undefined ? undefined : departments.byId.get(departmentId);
            reader.employees.push({
                id,
                fullName: `${lastName} Иван`,
                login: id,
                position: 'Менеджер',
                department:
                    department === undefined
                        ? null
                        : { id: department.id, name: department.name.value },
            });
        },
    };
}

export function node(
    id: string,
    name: string,
    parentId: string | null,
    isHeaded: boolean,
): OrgDepartmentNode {
    return { id, name, parentId, isHeaded };
}
