import { describe, expect, it, vi } from 'vitest';
import type {
    EmployeeCandidate,
    LookupItem,
    MetricCandidate,
} from '../../domain/analytics/analytics-results';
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
        { id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null },
        { id: 'd2', name: 'Поддержка', headUserId: null, parentId: null },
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
        const items: LookupItem[] = [{ id: 'g1', name: 'Возражения', kind: 'metric_group' }];
        const query = new FakeCallAnalyticsQuery({ reference: { metric_group: items } });
        const spy = vi.spyOn(query, 'lookupReference');
        const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
        const res = await useCase.execute('metric_group', 'возражения', 'p1');
        expect(res).toEqual(items);
        expect(spy).toHaveBeenCalledWith('metric_group', 'возражения', 'p1', 20);
    });

    describe('metric', () => {
        const cand = (metricId: string, title: string, scores: number): MetricCandidate => ({
            metricId,
            title,
            projectId: 'p1',
            projectTitle: 'Проект',
            groupId: null,
            scores,
        });

        it('кандидаты all ранжируются, projectId передаётся', async () => {
            const query = new FakeCallAnalyticsQuery({
                metrics: [
                    cand('1', 'Приветствие и представление', 90),
                    cand('2', 'Приветствие', 3),
                ],
            });
            const spy = vi.spyOn(query, 'findMetricCandidates');
            const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
            const res = await useCase.execute('metric', 'приветствие', 'p1');
            expect(res.map((i) => i.id)).toEqual(['2', '1']);
            expect(spy).toHaveBeenCalledTimes(1);
            expect(spy).toHaveBeenCalledWith('приветствие', 'p1', 'all', expect.any(Number));
        });

        it('«озвучивание ЦИ»: all пусто - повтор any, «Продажа ЦИ» первой', async () => {
            const query = new FakeCallAnalyticsQuery({
                metrics: [cand('1', 'Озвучивание цены', 10), cand('2', 'Продажа ЦИ', 50)],
            });
            const spy = vi.spyOn(query, 'findMetricCandidates');
            const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
            const res = await useCase.execute('metric', 'озвучивание ЦИ');
            expect(res.length).toBeGreaterThan(0);
            expect(spy.mock.calls.map((c) => c[2])).toEqual(['all', 'any']);
            expect(res[0]?.id).toBe('2');
        });

        it('однословный пустой запрос повторно не выполняется', async () => {
            const query = new FakeCallAnalyticsQuery({ metrics: [] });
            const spy = vi.spyOn(query, 'findMetricCandidates');
            const useCase = new LookupReferenceUseCase(query, new FakeOrgStructure(ORG));
            expect(await useCase.execute('metric', 'несуществующая')).toEqual([]);
            expect(spy).toHaveBeenCalledTimes(1);
        });

        it('ограничивает ответ LOOKUP_LIMIT', async () => {
            const many = Array.from({ length: 30 }, (_, i) =>
                cand(String(i), `ЦИ ${String(i)}`, i),
            );
            const useCase = new LookupReferenceUseCase(
                new FakeCallAnalyticsQuery({ metrics: many }),
                new FakeOrgStructure(ORG),
            );
            expect(await useCase.execute('metric', 'ци')).toHaveLength(20);
        });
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
                headUserId: null,
                parentId: null,
            })),
            employees: [],
        });
        const uc2 = new LookupReferenceUseCase(query, new FakeOrgStructure(depts));
        expect((await uc2.execute('department', 'отдел')).length).toBe(20);
    });
});
