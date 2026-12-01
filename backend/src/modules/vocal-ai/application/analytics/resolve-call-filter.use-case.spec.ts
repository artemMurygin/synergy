import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import type { EmployeeCandidate } from '../../domain/analytics/analytics-results';
import { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import { FakeCallAnalyticsQuery, FakeOrgStructure } from './analytics-test-doubles';
import { ResolveCallFilterUseCase } from './resolve-call-filter.use-case';

const emp = (fullName: string, managerId: string | null): EmployeeCandidate => ({
    key: managerId ?? `name:${fullName.toLowerCase()}`,
    fullName,
    managerId,
    projects: ['p1'],
    calls: 5,
});

const EMPLOYEES = [
    emp('Иванов Иван Иванович', 'ivanov@example.test'),
    emp('Петров Пётр Петрович', 'petrov@example.test'),
    emp('Сидорова Анна Сергеевна', 'sidorova@example.test'),
    emp('Козлов Олег Игоревич', 'kozlov1@example.test'),
    emp('Козлов Олег Петрович', 'kozlov2@example.test'),
];

const REFERENCE = {
    metric: [{ id: 'm1', name: 'Приветствие', kind: 'metric' as const }],
    tag: [{ id: 'tv1', name: 'Цена', kind: 'tag' as const, extra: { tag: 'Возражение' } }],
    summary_type: [{ id: 's1', name: 'Итог звонка', kind: 'summary_type' as const }],
};

const ORG = OrgSnapshot.create({
    departments: [
        { id: 'd1', name: 'Отдел продаж' },
        { id: 'd2', name: 'Поддержка' },
    ],
    employees: [
        {
            userId: 'ivanov',
            fullName: 'Ivanov',
            email: 'Ivanov@example.test',
            departmentId: 'd1',
            isActive: true,
        },
        {
            userId: 'petrov',
            fullName: 'petrov',
            email: 'petrov@example.test',
            departmentId: 'd1',
            isActive: true,
        },
        {
            userId: 'sidorova',
            fullName: 'sidorova',
            email: 'sidorova@example.test',
            departmentId: 'd2',
            isActive: true,
        },
    ],
});
const EMPTY_ORG = OrgSnapshot.create({ departments: [], employees: [] });

function setup(org = ORG): ResolveCallFilterUseCase {
    const query = new FakeCallAnalyticsQuery({ employees: EMPLOYEES, reference: REFERENCE });
    return new ResolveCallFilterUseCase(query, new FakeOrgStructure(org));
}

describe('ResolveCallFilterUseCase: сотрудники', () => {
    it('группа из трёх ФИО даёт три ключа', async () => {
        const res = await setup().execute({
            employees: ['Иванов Иван Иванович', 'петров пётр петрович', 'Сидорова'],
        });
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.filter.employeeKeys.map((k) => k.value)).toEqual([
            'ivanov@example.test',
            'petrov@example.test',
            'sidorova@example.test',
        ]);
        expect(res.echo.toJSON().employees).toEqual([
            'Иванов Иван Иванович',
            'Петров Пётр Петрович',
            'Сидорова Анна Сергеевна',
        ]);
    });

    it('managerId разрешается в сотрудника', async () => {
        const res = await setup().execute({ employees: ['kozlov2@example.test'] });
        expect(res.kind).toBe('ok');
        if (res.kind === 'ok') {
            expect(res.filter.employeeKeys.map((k) => k.value)).toEqual(['kozlov2@example.test']);
        }
    });

    it('0 кандидатов -> not_found', async () => {
        const res = await setup().execute({ employees: ['Несуществующий'] });
        expect(res).toEqual({ kind: 'not_found', what: 'employee', values: ['Несуществующий'] });
    });

    it('больше одного кандидата -> ambiguous с managerId', async () => {
        const res = await setup().execute({ employees: ['Козлов Олег'] });
        expect(res.kind).toBe('ambiguous');
        if (res.kind !== 'ambiguous') return;
        expect(res.name).toBe('Козлов Олег');
        expect(res.candidates.map((c) => c.managerId)).toEqual([
            'kozlov1@example.test',
            'kozlov2@example.test',
        ]);
    });
});

describe('ResolveCallFilterUseCase: отделы', () => {
    it('отдел по названию и по id даёт ключи сотрудников отдела', async () => {
        for (const dep of ['отдел продаж', 'd1']) {
            const res = await setup().execute({ departments: [dep] });
            expect(res.kind).toBe('ok');
            if (res.kind !== 'ok') return;
            expect(res.filter.employeeKeys.map((k) => k.value).sort()).toEqual([
                'ivanov@example.test',
                'petrov@example.test',
            ]);
            expect(res.echo.toJSON().departments).toEqual(['Отдел продаж']);
        }
    });

    it('неизвестный отдел -> not_found', async () => {
        const res = await setup().execute({ departments: ['Бухгалтерия'] });
        expect(res).toEqual({ kind: 'not_found', what: 'department', values: ['Бухгалтерия'] });
    });

    it('пустая оргструктура -> org_structure_missing', async () => {
        const res = await setup(EMPTY_ORG).execute({ departments: ['Отдел продаж'] });
        expect(res).toEqual({ kind: 'org_structure_missing' });
    });

    it('оргструктура не запрашивается без отделов', async () => {
        const res = await setup(EMPTY_ORG).execute({});
        expect(res.kind).toBe('ok');
    });

    it('сотрудники и отделы пересекаются (И)', async () => {
        const res = await setup().execute({
            employees: ['Иванов Иван Иванович', 'Сидорова'],
            departments: ['d1'],
        });
        expect(res.kind).toBe('ok');
        if (res.kind === 'ok') {
            expect(res.filter.employeeKeys.map((k) => k.value)).toEqual(['ivanov@example.test']);
        }
    });
});

describe('ResolveCallFilterUseCase: справочники и эхо', () => {
    it('метрика, значение тега и тип саммари проверяются, названия попадают в echo', async () => {
        const res = await setup().execute({
            metrics: [{ metricId: 'm1', status: 'failed' }],
            tags: { anyOf: ['tv1'] },
            text: { query: 'цена', in: ['summaries'], summaryTypeIds: ['s1'] },
        });
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.filter.metrics).toHaveLength(1);
        const echo = res.echo.toJSON();
        expect(echo.metrics).toEqual(['Приветствие']);
        expect(echo.tags).toEqual({ anyOf: ['Возражение: Цена'] });
        expect(echo.values).toEqual(['саммари: Итог звонка']);
    });

    it.each([
        ['metric', { metrics: [{ metricId: 'zzz' }] }],
        ['tag', { tags: { noneOf: ['zzz'] } }],
        [
            'summary_type',
            { text: { query: 'q', in: ['summaries' as const], summaryTypeIds: ['zzz'] } },
        ],
    ])('неизвестный %s -> not_found', async (what, input) => {
        const res = await setup().execute(input);
        expect(res).toEqual({ kind: 'not_found', what, values: ['zzz'] });
    });

    it('пустой ввод даёт пустой фильтр', async () => {
        const res = await setup().execute({});
        expect(res.kind).toBe('ok');
        if (res.kind === 'ok') expect(res.filter.isEmpty()).toBe(true);
    });
});

describe('ResolveCallFilterUseCase: поиск по номеру телефона', () => {
    it('отказ ArgumentInvalidError без обращения к порту звонков', async () => {
        const query = new FakeCallAnalyticsQuery({ employees: EMPLOYEES, reference: REFERENCE });
        const useCase = new ResolveCallFilterUseCase(query, new FakeOrgStructure(ORG));
        await expect(
            useCase.execute({ text: { query: '+7 (900) 000-00-00', in: ['summaries'] } }),
        ).rejects.toThrow(ArgumentInvalidError);
        expect(query.findEmployeesCalls).toEqual([]);
        expect(query.aggregate).not.toHaveBeenCalled();
        expect(query.search).not.toHaveBeenCalled();
        expect(query.getSections).not.toHaveBeenCalled();
    });
});
