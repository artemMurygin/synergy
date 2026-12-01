import { describe, expect, it, vi } from 'vitest';
import type { EmployeeCandidate, LookupItem } from '../../domain/analytics/analytics-results';
import { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import { FakeCallAnalyticsQuery, FakeOrgStructure } from './analytics-test-doubles';
import { LookupReferenceUseCase } from './lookup-reference.use-case';

const emp = (fullName: string, managerId: string): EmployeeCandidate => ({
    key: managerId,
    fullName,
    managerId,
    projects: ['p1'],
    calls: 4,
});

const ORG = OrgSnapshot.create({
    departments: [
        { id: 'd1', name: 'Отдел продаж' },
        { id: 'd2', name: 'Поддержка' },
    ],
    employees: [
        { userId: 'a', fullName: 'a', email: 'a@example.test', departmentId: 'd1', isActive: true },
        { userId: 'b', fullName: 'b', email: 'b@example.test', departmentId: 'd1', isActive: true },
        { userId: 'c', fullName: 'c', email: 'c@example.test', departmentId: 'd2', isActive: true },
    ],
});

describe('LookupReferenceUseCase', () => {
    it('employee использует findEmployees', async () => {
        const query = new FakeCallAnalyticsQuery({
            employees: [emp('Иванов Иван', 'a@example.test')],
        });
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
        const res = await useCase.execute('employee', 'иванов');
        expect(query.findEmployeesCalls).toEqual(['иванов']);
        expect(res).toHaveLength(1);
        expect(res[0]).toMatchObject({
            id: 'a@example.test',
            name: 'Иванов Иван',
            kind: 'employee',
        });
        expect(res[0].extra).toMatchObject({ calls: 4 });
    });

    it('department берёт отделы из оргструктуры с числом сотрудников', async () => {
        const query = new FakeCallAnalyticsQuery();
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
        const res = await useCase.execute('department', 'продаж');
        expect(res).toEqual([
            { id: 'd1', name: 'Отдел продаж', kind: 'department', extra: { employees: 2 } },
        ]);
    });

    it('department при пустой оргструктуре возвращает пустой список', async () => {
        const query = new FakeCallAnalyticsQuery();
        const empty = OrgSnapshot.create({ departments: [], employees: [] });
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(empty));
        expect(await useCase.execute('department', 'x')).toEqual([]);
    });

    it('остальные виды идут через lookupReference с projectId', async () => {
        const items: LookupItem[] = [{ id: 'm1', name: 'Приветствие', kind: 'metric' }];
        const query = new FakeCallAnalyticsQuery({ reference: { metric: items } });
        const spy = vi.spyOn(query, 'lookupReference');
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
        const res = await useCase.execute('metric', 'приветствие', 'p1');
        expect(res).toEqual(items);
        expect(spy).toHaveBeenCalledWith('metric', 'приветствие', 'p1', 20);
    });

    it('ограничивает результат 20 записями', async () => {
        const many = Array.from({ length: 30 }, (_, i) =>
            emp(`Сотрудник ${String(i)}`, `e${String(i)}@example.test`),
        );
        const query = new FakeCallAnalyticsQuery({ employees: many });
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
        expect((await useCase.execute('employee', 'сотрудник')).length).toBeLessThanOrEqual(20);
        const depts = OrgSnapshot.create({
            departments: Array.from({ length: 30 }, (_, i) => ({
                id: `d${String(i)}`,
                name: `Отдел ${String(i)}`,
            })),
            employees: [],
        });
        const uc2 = new LookupReferenceUseCase(query, new FakeOrgStructure(depts));
        expect((await uc2.execute('department', 'отдел')).length).toBe(20);
    });
});
