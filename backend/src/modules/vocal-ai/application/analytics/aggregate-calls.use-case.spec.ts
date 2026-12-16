import { describe, expect, it } from 'vitest';
import { EmployeeKey } from '../../domain/analytics/employee-key.value-object';
import type { AggregateRow, EmployeeCandidate } from '../../domain/analytics/analytics-results';
import { AggregationSpec } from '../../domain/analytics/aggregation-spec.value-object';
import { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import { AggregateCallsUseCase } from './aggregate-calls.use-case';
import type { ResolveCallFilterInput } from './resolve-call-filter.use-case';
import { FakeCallAnalyticsQuery, FakeOrgStructure } from './analytics-test-doubles';

const emp = (fullName: string, managerId: string): EmployeeCandidate => ({
    key: managerId,
    fullName,
    managerId,
    projects: ['p1'],
    calls: 5,
});

const EMPLOYEES = [
    emp('Иванов Иван Иванович', 'ivanov@example.test'),
    emp('Козлов Олег Игоревич', 'kozlov1@example.test'),
    emp('Козлов Олег Петрович', 'kozlov2@example.test'),
];

const ORG = OrgSnapshot.create({
    departments: [{ id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null }],
    employees: [
        {
            userId: 'ivanov',
            fullName: 'ivanov',
            email: 'ivanov@example.test',
            departmentId: 'd1',
            isActive: true,
        },
    ],
});
const EMPTY_ORG = OrgSnapshot.create({ departments: [], employees: [] });

const ROW: AggregateRow = { dimensions: {}, labels: {}, calls: 3, measures: { calls: 3 } };
const RESULT = { rows: [ROW], totals: ROW, totalRows: 1 };

function setup(org = ORG): {
    query: FakeCallAnalyticsQuery;
    useCase: {
        execute: (
            input: ResolveCallFilterInput,
            spec: AggregationSpec,
            actor?: string,
        ) => ReturnType<AggregateCallsUseCase['execute']>;
    };
    snapshots: () => number;
} {
    const query = new FakeCallAnalyticsQuery({ employees: EMPLOYEES });
    query.aggregate.mockResolvedValue(RESULT);
    const orgPort = new FakeOrgStructure(org);
    let snapshots = 0;
    const counting = {
        snapshot: (): Promise<OrgSnapshot> => {
            snapshots += 1;
            return orgPort.snapshot();
        },
    };
    const real = new AggregateCallsUseCase(query, counting);
    const useCase = {
        execute: (input: ResolveCallFilterInput, s: AggregationSpec, actor = 'actor') =>
            real.execute(input, s, actor),
    };
    return { query, useCase, snapshots: () => snapshots };
}

const spec = (groupBy: ('employee' | 'department')[] = []): AggregationSpec =>
    AggregationSpec.create({ groupBy, measures: ['calls'] });

describe('AggregateCallsUseCase', () => {
    it('возвращает ошибку ambiguous и не выполняет запрос', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Козлов Олег'] }, spec());
        expect(res.kind).toBe('ambiguous');
        expect(query.aggregate).not.toHaveBeenCalled();
    });

    it('возвращает not_found и не выполняет запрос', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Несуществующий'] }, spec());
        expect(res.kind).toBe('not_found');
        expect(query.aggregate).not.toHaveBeenCalled();
    });

    it('возвращает org_structure_missing для отдела при пустой оргструктуре', async () => {
        const { query, useCase } = setup(EMPTY_ORG);
        const res = await useCase.execute({ departments: ['Отдел продаж'] }, spec());
        expect(res.kind).toBe('org_structure_missing');
        expect(query.aggregate).not.toHaveBeenCalled();
    });

    it('возвращает org_structure_missing, если сотрудники звонков не сопоставлены с отделом', async () => {
        const stranger = OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null }],
            employees: [
                {
                    userId: 'nobody',
                    fullName: 'nobody',
                    email: 'nobody@other.test',
                    departmentId: 'd1',
                    isActive: true,
                },
            ],
        });
        const { query, useCase } = setup(stranger);
        const res = await useCase.execute({}, spec(['department']));
        expect(res.kind).toBe('org_structure_missing');
        const filtered = await useCase.execute({ departments: ['Отдел продаж'] }, spec());
        expect(filtered.kind).toBe('org_structure_missing');
        expect(query.aggregate).not.toHaveBeenCalled();
    });

    it('не берёт снимок оргструктуры без отдела в фильтре и группировке', async () => {
        const { query, useCase, snapshots } = setup();
        const res = await useCase.execute({}, spec(['employee']));
        expect(res.kind).toBe('ok');
        expect(snapshots()).toBe(0);
        expect(query.aggregate.mock.calls[0][2]).toBeNull();
    });

    it('берёт снимок при группировке по отделу', async () => {
        const { query, useCase, snapshots } = setup();
        await useCase.execute({}, spec(['department']));
        expect(snapshots()).toBeGreaterThan(0);
        expect(query.aggregate.mock.calls[0][2]).toBe(ORG);
    });

    it('при пустой оргструктуре и группировке по отделу возвращает org_structure_missing', async () => {
        const { query, useCase } = setup(EMPTY_ORG);
        const res = await useCase.execute({}, spec(['department']));
        expect(res.kind).toBe('org_structure_missing');
        expect(query.aggregate).not.toHaveBeenCalled();
    });

    it('добавляет unsupportedProblemRuleProjects и echo', async () => {
        const { query, useCase } = setup();
        query.unsupportedProblemRuleProjects.mockResolvedValue([
            { projectId: 'p9', title: 'Проект 9' },
        ]);
        const res = await useCase.execute({ employees: ['Иванов Иван Иванович'] }, spec());
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.rows).toEqual([ROW]);
        expect(res.totals).toEqual(ROW);
        expect(res.totalRows).toBe(1);
        expect(res.unsupportedProblemRuleProjects).toEqual([
            { projectId: 'p9', title: 'Проект 9' },
        ]);
        expect(res.echo.toJSON().employees).toEqual(['Иванов Иван Иванович']);
    });

    it('передаёт unlinked и исключение пользователя по actorUserId', async () => {
        const { query, useCase } = setup(PEOPLE);
        const res = await useCase.execute(
            { employeeIds: ['ivanov', 'nomail'], excludeMe: true },
            spec(),
            'kozlov1',
        );
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.unlinked.employees).toEqual([
            { id: 'nomail', name: 'Без Почты', reason: 'no_email' },
        ]);
        expect(query.aggregate).toHaveBeenCalledWith(
            expect.objectContaining({
                excludedEmployeeKeys: [new EmployeeKey('kozlov1@example.test')],
            }),
            expect.anything(),
            null,
        );
    });

    it('no_linked_employees: запрос по звонкам не выполняется', async () => {
        const { query, useCase } = setup(PEOPLE);
        const res = await useCase.execute({ employeeIds: ['nomail'] }, spec());
        expect(res.kind).toBe('no_linked_employees');
        expect(query.aggregate).not.toHaveBeenCalled();
        expect(query.unsupportedProblemRuleProjects).not.toHaveBeenCalled();
    });
});

const PEOPLE = OrgSnapshot.create({
    departments: [{ id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null }],
    employees: [
        {
            userId: 'ivanov',
            fullName: 'Иванов',
            email: 'IVANOV@example.test',
            departmentId: 'd1',
            isActive: true,
        },
        {
            userId: 'nomail',
            fullName: 'Без Почты',
            email: null,
            departmentId: 'd1',
            isActive: true,
        },
        {
            userId: 'kozlov1',
            fullName: 'Козлов',
            email: 'kozlov1@example.test',
            departmentId: 'd1',
            isActive: true,
        },
    ],
});
