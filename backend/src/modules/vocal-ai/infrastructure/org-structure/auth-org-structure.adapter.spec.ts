import { describe, expect, it, vi, type Mock } from 'vitest';
import type { EmployeeListResult } from '../../../auth/application/list-employees.use-case';
import type { DepartmentView } from '../../../auth/domain/department-view';
import type { EmployeeListFilter, EmployeeView } from '../../../auth/domain/employee-view';
import { AuthOrgStructureAdapter } from './auth-org-structure.adapter';

const dep = (id: string, name: string): DepartmentView => ({
    id,
    name,
    parentId: null,
    head: null,
    employeeCount: 0,
});

const emp = (
    n: number,
    email: string | null,
    department: { id: string; name: string } | null,
    isActive = true,
): EmployeeView => ({
    id: `e${String(n)}`,
    login: `login${String(n)}`,
    isActive,
    mustChangePassword: false,
    fullName: `Сотрудник ${String(n)}`,
    lastName: null,
    firstName: null,
    middleName: null,
    position: null,
    email,
    scrmEmployeeId: null,
    department,
    roles: [],
    managerId: null,
    manager: null,
});

interface Setup {
    adapter: AuthOrgStructureAdapter;
    list: { execute: Mock<(filter: EmployeeListFilter) => Promise<EmployeeListResult>> };
    departments: { execute: Mock<() => Promise<DepartmentView[]>> };
    advance: (ms: number) => number;
}

function setup(employees: EmployeeView[], pageSize = 2): Setup {
    const departments = {
        execute: vi.fn(() => Promise.resolve([dep('d1', 'Продажи'), dep('d2', 'Поддержка')])),
    };
    const list = {
        execute: vi.fn((filter: EmployeeListFilter) => {
            const effectiveLimit = Math.min(filter.limit, pageSize);
            const start = (filter.page - 1) * effectiveLimit;
            const filtered =
                filter.isActive === undefined
                    ? employees
                    : employees.filter((e) => e.isActive === filter.isActive);
            return Promise.resolve({
                items: filtered.slice(start, start + effectiveLimit),
                total: filtered.length,
                limit: effectiveLimit,
                page: filter.page,
            });
        }),
    };
    let now = 1_000_000;
    const adapter = new AuthOrgStructureAdapter(list, departments, () => now);
    return { adapter, list, departments, advance: (ms: number) => (now += ms) };
}

const sales = { id: 'd1', name: 'Продажи' };
const support = { id: 'd2', name: 'Поддержка' };

describe('AuthOrgStructureAdapter', () => {
    it('читает все страницы, включая уволенных, и приводит email к нижнему регистру', async () => {
        const { adapter } = setup([
            emp(1, 'Ivan@Example.com', sales),
            emp(2, 'olga@example.com', support),
            emp(3, 'Petr@Example.com', sales, false),
            emp(4, 'anna@example.com', support),
            emp(5, 'maria@example.com', sales),
        ]);
        const snap = await adapter.snapshot();
        expect(snap.departments).toEqual([
            { id: 'd1', name: 'Продажи', headUserId: null, parentId: null },
            { id: 'd2', name: 'Поддержка', headUserId: null, parentId: null },
        ]);
        expect(snap.departmentByEmail.size).toBe(5);
        expect(snap.departmentByEmail.get('ivan@example.com')).toBe('d1');
        expect(snap.departmentByEmail.get('petr@example.com')).toBe('d1');
        expect(snap.departmentByEmail.get('maria@example.com')).toBe('d1');
    });

    it('заполняет руководителя и родителя отдела из auth', async () => {
        const { adapter, departments } = setup([]);
        departments.execute.mockResolvedValue([
            {
                ...dep('d1', 'Продажи'),
                head: { id: 'u7', login: 'boss', fullName: 'Босс', isActive: true },
            },
            { ...dep('d2', 'Группа А'), parentId: 'd1' },
        ]);
        const snap = await adapter.snapshot();
        expect(snap.departments).toEqual([
            { id: 'd1', name: 'Продажи', headUserId: 'u7', parentId: null },
            { id: 'd2', name: 'Группа А', headUserId: null, parentId: 'd1' },
        ]);
    });

    it('кладёт всех сотрудников, включая без email, без отдела и уволенных', async () => {
        const { adapter } = setup([
            emp(1, null, sales),
            emp(2, 'nodep@example.com', null),
            emp(3, 'OK@example.com ', support),
            emp(4, '  ', sales, false),
        ]);
        const snap = await adapter.snapshot();
        expect(snap.employees).toEqual([
            {
                userId: 'e1',
                fullName: 'Сотрудник 1',
                email: null,
                departmentId: 'd1',
                isActive: true,
            },
            {
                userId: 'e2',
                fullName: 'Сотрудник 2',
                email: 'nodep@example.com',
                departmentId: null,
                isActive: true,
            },
            {
                userId: 'e3',
                fullName: 'Сотрудник 3',
                email: 'ok@example.com',
                departmentId: 'd2',
                isActive: true,
            },
            {
                userId: 'e4',
                fullName: 'Сотрудник 4',
                email: null,
                departmentId: 'd1',
                isActive: false,
            },
        ]);
        expect([...snap.departmentByEmail.keys()]).toEqual(['ok@example.com']);
        expect(snap.activeWithoutEmailCount(['d1'])).toBe(1);
    });

    it('кэширует снимок на 5 минут и обновляет после TTL', async () => {
        const { adapter, list, departments, advance } = setup([emp(1, 'a@example.com', sales)]);
        const first = await adapter.snapshot();
        const calls = list.execute.mock.calls.length;
        advance(5 * 60_000 - 1);
        expect(await adapter.snapshot()).toBe(first);
        expect(list.execute.mock.calls.length).toBe(calls);
        expect(departments.execute).toHaveBeenCalledTimes(1);

        advance(2);
        const refreshed = await adapter.snapshot();
        expect(refreshed).not.toBe(first);
        expect(departments.execute).toHaveBeenCalledTimes(2);
        expect(list.execute.mock.calls.length).toBeGreaterThan(calls);
    });
});
