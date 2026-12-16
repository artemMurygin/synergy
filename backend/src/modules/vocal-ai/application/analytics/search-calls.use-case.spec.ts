import { describe, expect, it } from 'vitest';
import { EmployeeKey } from '../../domain/analytics/employee-key.value-object';
import type { CallSearchItem, EmployeeCandidate } from '../../domain/analytics/analytics-results';
import { SearchSpec } from '../../domain/analytics/search-spec.value-object';
import { FakeCallAnalyticsQuery } from './analytics-test-doubles';
import { SearchCallsUseCase } from './search-calls.use-case';
import { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';
import type { ResolveCallFilterInput } from './resolve-call-filter.use-case';

const emp = (fullName: string, managerId: string): EmployeeCandidate => ({
    key: managerId,
    fullName,
    managerId,
    projects: [],
    calls: 1,
});

const CALL: CallSearchItem = {
    id: '1',
    callCreatedAt: null,
    employee: 'Иванов Иван Иванович',
    projectId: 'p1',
    spaceId: null,
    projectTitle: 'Проект',
    scorePercent: 80,
    durationSeconds: 60,
    problem: false,
};

const PEOPLE = OrgSnapshot.create({
    departments: [{ id: 'd1', name: 'Отдел', headUserId: null, parentId: null }],
    employees: [
        {
            userId: 'ivanov',
            fullName: 'Иванов',
            email: 'Ivanov@example.test',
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
            userId: 'vera',
            fullName: 'Вера',
            email: 'vera@example.test',
            departmentId: 'd1',
            isActive: true,
        },
    ],
});

interface Runner {
    execute: (
        input: ResolveCallFilterInput,
        spec: SearchSpec,
        actor?: string,
    ) => ReturnType<SearchCallsUseCase['execute']>;
}

function setup(
    org: OrgStructurePort = { snapshot: () => Promise.reject(new Error('org не нужен')) },
): {
    query: FakeCallAnalyticsQuery;
    useCase: Runner;
} {
    const query = new FakeCallAnalyticsQuery({
        employees: [
            emp('Иванов Иван Иванович', 'ivanov@example.test'),
            emp('Козлов Олег Игоревич', 'k1@example.test'),
            emp('Козлов Олег Петрович', 'k2@example.test'),
        ],
    });
    query.search.mockResolvedValue({ calls: [CALL], total: 7 });
    const real = new SearchCallsUseCase(query, org);
    return {
        query,
        useCase: { execute: (input, spec, actor = 'actor') => real.execute(input, spec, actor) },
    };
}

describe('SearchCallsUseCase', () => {
    it('возвращает calls, total и echo', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute(
            { employees: ['Иванов Иван Иванович'] },
            SearchSpec.create({}),
        );
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.calls).toEqual([CALL]);
        expect(res.total).toBe(7);
        expect(res.echo.toJSON().employees).toEqual(['Иванов Иван Иванович']);
        expect(query.search).toHaveBeenCalledTimes(1);
    });

    it('ранний ответ ambiguous без запроса', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Козлов Олег'] }, SearchSpec.create({}));
        expect(res.kind).toBe('ambiguous');
        expect(query.search).not.toHaveBeenCalled();
    });

    it('ранний ответ not_found без запроса', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Никто'] }, SearchSpec.create({}));
        expect(res.kind).toBe('not_found');
        expect(query.search).not.toHaveBeenCalled();
    });

    it('возвращает unlinked и применяет исключение пользователя', async () => {
        const { query, useCase } = setup({ snapshot: () => Promise.resolve(PEOPLE) });
        const res = await useCase.execute(
            { employeeIds: ['ivanov', 'nomail', 'vera'], excludeMe: true },
            SearchSpec.create({}),
            'ivanov',
        );
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.unlinked.employees.map((e) => [e.id, e.reason])).toEqual([
            ['nomail', 'no_email'],
            ['vera', 'email_not_in_calls'],
        ]);
        expect(query.search).toHaveBeenCalledWith(
            expect.objectContaining({
                excludedEmployeeKeys: [new EmployeeKey('ivanov@example.test')],
            }),
            expect.anything(),
        );
    });

    it('no_linked_employees без запроса по звонкам', async () => {
        const { query, useCase } = setup({ snapshot: () => Promise.resolve(PEOPLE) });
        const res = await useCase.execute({ employeeIds: ['nomail'] }, SearchSpec.create({}));
        expect(res.kind).toBe('no_linked_employees');
        expect(query.search).not.toHaveBeenCalled();
    });
});
