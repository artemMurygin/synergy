import { describe, expect, it, vi } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import type { EmployeeCandidate } from '../../domain/analytics/analytics-results';
import { NO_MATCH_EMPLOYEE_KEY } from '../../domain/analytics/employee-key.value-object';
import { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import { FakeCallAnalyticsQuery, FakeOrgStructure } from './analytics-test-doubles';
import { ResolveCallFilterUseCase } from './resolve-call-filter.use-case';
import type {
    ResolveCallFilterInput,
    ResolveCallFilterResult,
} from './resolve-call-filter.use-case';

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

const METRICS = [
    {
        metricId: 'm1',
        title: 'Приветствие',
        projectId: 'p1',
        projectTitle: null,
        groupId: null,
        scores: 1,
    },
];

const REFERENCE = {
    tag: [{ id: 'tv1', name: 'Цена', kind: 'tag' as const, extra: { tag: 'Возражение' } }],
    summary_type: [{ id: 's1', name: 'Итог звонка', kind: 'summary_type' as const }],
};

const ORG = OrgSnapshot.create({
    departments: [
        { id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null },
        { id: 'd2', name: 'Поддержка', headUserId: null, parentId: null },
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

const ACTOR = 'actor-user';

interface Runner {
    execute: (input: ResolveCallFilterInput, actor?: string) => Promise<ResolveCallFilterResult>;
}

function runner(useCase: ResolveCallFilterUseCase): Runner {
    return { execute: (input, actor = ACTOR) => useCase.execute(input, actor) };
}

function setup(org = ORG): Runner {
    const query = new FakeCallAnalyticsQuery({
        employees: EMPLOYEES,
        reference: REFERENCE,
        metrics: METRICS,
    });
    return runner(new ResolveCallFilterUseCase(query, new FakeOrgStructure(org)));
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
        const query = new FakeCallAnalyticsQuery({
            employees: EMPLOYEES,
            reference: REFERENCE,
            metrics: METRICS,
        });
        const useCase = new ResolveCallFilterUseCase(query, new FakeOrgStructure(ORG));
        await expect(
            useCase.execute({ text: { query: '+7 (900) 000-00-00', in: ['summaries'] } }, ACTOR),
        ).rejects.toThrow(ArgumentInvalidError);
        expect(query.findEmployeesCalls).toEqual([]);
        expect(query.aggregate).not.toHaveBeenCalled();
        expect(query.search).not.toHaveBeenCalled();
        expect(query.getSections).not.toHaveBeenCalled();
    });
});

interface OrgPerson {
    userId: string;
    fullName: string;
    email: string | null;
    departmentId: string | null;
    isActive?: boolean;
}

const person = (p: OrgPerson): OrgPerson & { isActive: boolean } => ({ isActive: true, ...p });

const CALL_EMPLOYEES = [
    emp('Анна из звонков', 'anna@example.test'),
    emp('Иванов Иван', 'ivanov1@example.test'),
    emp('Иванов Иван', 'ivanov2@example.test'),
    emp('Уволенный Пётр', 'fired@example.test'),
    emp('Руководитель', 'boss@example.test'),
    emp('Коллега', 'colleague@example.test'),
];

const PEOPLE_ORG = OrgSnapshot.create({
    departments: [
        { id: 'd1', name: 'Отдел продаж', headUserId: null, parentId: null },
        { id: 'd2', name: 'Поддержка', headUserId: null, parentId: null },
    ],
    employees: [
        person({
            userId: 'anna',
            fullName: 'Анна Карточкина',
            email: ' Anna@Example.test ',
            departmentId: 'd1',
        }),
        person({ userId: 'boris', fullName: 'Борис Безпочтовый', email: null, departmentId: 'd1' }),
        person({
            userId: 'vera',
            fullName: 'Вера Нетзвонков',
            email: 'vera@example.test',
            departmentId: 'd1',
        }),
        person({
            userId: 'iv1',
            fullName: 'Иванов Иван Первый',
            email: 'IVANOV1@example.test',
            departmentId: 'd2',
        }),
        person({
            userId: 'fired',
            fullName: 'Уволенный Пётр',
            email: 'fired@example.test',
            departmentId: 'd2',
            isActive: false,
        }),
        person({
            userId: 'boss',
            fullName: 'Руководитель Отдела',
            email: 'boss@example.test',
            departmentId: 'd2',
        }),
        person({
            userId: 'colleague',
            fullName: 'Коллега Отдела',
            email: 'colleague@example.test',
            departmentId: 'd2',
        }),
        person({
            userId: 'nomail-boss',
            fullName: 'Начальник Безпочты',
            email: ' ',
            departmentId: 'd2',
        }),
    ],
});

function peopleSetup(org = PEOPLE_ORG): { run: Runner; query: FakeCallAnalyticsQuery } {
    const query = new FakeCallAnalyticsQuery({ employees: CALL_EMPLOYEES });
    return { run: runner(new ResolveCallFilterUseCase(query, new FakeOrgStructure(org))), query };
}

const keysOf = (res: ResolveCallFilterResult): string[] =>
    res.kind === 'ok' ? res.filter.employeeKeys.map((k) => k.value).sort() : [];

describe('ResolveCallFilterUseCase: employeeIds', () => {
    it('сотрудник по id находится по email без регистра и пробелов, по ФИО не подбирается', async () => {
        const { run, query } = peopleSetup();
        const res = await run.execute({ employeeIds: ['anna', 'iv1'] });
        expect(res.kind).toBe('ok');
        expect(keysOf(res)).toEqual(['anna@example.test', 'ivanov1@example.test']);
        expect(query.findEmployeesCalls).toEqual([]);
        if (res.kind === 'ok') {
            expect(res.echo.toJSON().employees).toEqual(['Анна Карточкина', 'Иванов Иван Первый']);
        }
    });

    it('тёзка из звонков с другим managerId не попадает в фильтр', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['iv1'] });
        expect(keysOf(res)).toEqual(['ivanov1@example.test']);
    });

    it('уволенный сотрудник принимается', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['fired'] });
        expect(keysOf(res)).toEqual(['fired@example.test']);
    });

    it('неизвестный id -> not_found без запроса по звонкам', async () => {
        const { run, query } = peopleSetup();
        const spy = vi.spyOn(query, 'knownEmployeeKeys');
        const res = await run.execute({ employeeIds: ['anna', 'ghost'] });
        expect(res).toEqual({ kind: 'not_found', what: 'employee', values: ['ghost'] });
        expect(spy).not.toHaveBeenCalled();
    });

    it('employeeIds объединяются с employees в одну группу', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['anna'], employees: ['Коллега'] });
        expect(keysOf(res)).toEqual(['anna@example.test', 'colleague@example.test']);
    });

    it('группа пересекается с отделами по И; пустое пересечение не отбрасывает условие', async () => {
        const { run } = peopleSetup();
        const inter = await run.execute({ employeeIds: ['anna', 'iv1'], departments: ['d1'] });
        expect(keysOf(inter)).toEqual(['anna@example.test']);
        const empty = await run.execute({ employeeIds: ['iv1'], departments: ['d1'] });
        expect(keysOf(empty)).toEqual([NO_MATCH_EMPLOYEE_KEY]);
    });
});

describe('ResolveCallFilterUseCase: большие отделы', () => {
    const bigOrg = (
        employeesCount: number,
        departmentsCount: number,
    ): {
        org: OrgSnapshot;
        calls: EmployeeCandidate[];
    } => {
        const departments = Array.from({ length: departmentsCount }, (_, i) => ({
            id: `dep${String(i)}`,
            name: `Отдел ${String(i)}`,
            headUserId: null,
            parentId: null,
        }));
        const people = Array.from({ length: employeesCount }, (_, i) =>
            person({
                userId: `u${String(i)}`,
                fullName: `Сотрудник ${String(i)}`,
                email: `u${String(i)}@example.test`,
                departmentId: `dep${String(i % departmentsCount)}`,
            }),
        );
        return {
            org: OrgSnapshot.create({ departments, employees: people }),
            calls: people.map((p) => emp(p.fullName, p.email)),
        };
    };

    it('51+ сотрудников отдела раскрываются без ошибки', async () => {
        const { org, calls } = bigOrg(120, 1);
        const query = new FakeCallAnalyticsQuery({ employees: calls });
        const run = runner(new ResolveCallFilterUseCase(query, new FakeOrgStructure(org)));
        const res = await run.execute({ departments: ['dep0'] });
        expect(res.kind).toBe('ok');
        expect(keysOf(res)).toHaveLength(120);
    });

    it('58 отделов раскрываются все', async () => {
        const { org, calls } = bigOrg(300, 58);
        const query = new FakeCallAnalyticsQuery({ employees: calls });
        const run = runner(new ResolveCallFilterUseCase(query, new FakeOrgStructure(org)));
        const res = await run.execute({
            departments: Array.from({ length: 58 }, (_, i) => `dep${String(i)}`),
        });
        expect(res.kind).toBe('ok');
        expect(keysOf(res)).toHaveLength(300);
    });
});

describe('ResolveCallFilterUseCase: excludeMe', () => {
    const excluded = (res: ResolveCallFilterResult): string[] =>
        res.kind === 'ok' ? res.filter.excludedEmployeeKeys.map((k) => k.value) : [];

    it('исключает пользователя из отдела, остальные остаются', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ departments: ['d2'], excludeMe: true }, 'boss');
        expect(excluded(res)).toEqual(['boss@example.test']);
        expect(keysOf(res)).toEqual([
            'boss@example.test',
            'colleague@example.test',
            'fired@example.test',
            'ivanov1@example.test',
        ]);
    });

    it('без других условий исключаются только звонки пользователя', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ excludeMe: true }, 'boss');
        expect(res.kind).toBe('ok');
        expect(keysOf(res)).toEqual([]);
        expect(excluded(res)).toEqual(['boss@example.test']);
        if (res.kind === 'ok') expect(res.filter.isEmpty()).toBe(false);
    });

    it('если в отделе остался только пользователь, ключ отдела не пропадает', async () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'solo', name: 'Один', headUserId: null, parentId: null }],
            employees: [
                person({
                    userId: 'boss',
                    fullName: 'Босс',
                    email: 'boss@example.test',
                    departmentId: 'solo',
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ departments: ['solo'], excludeMe: true }, 'boss');
        expect(keysOf(res)).toEqual(['boss@example.test']);
        expect(excluded(res)).toEqual(['boss@example.test']);
    });

    it('пользователь без email: результат не меняется', async () => {
        const { run } = peopleSetup();
        const withExclude = await run.execute(
            { departments: ['d2'], excludeMe: true },
            'nomail-boss',
        );
        const without = await run.execute({ departments: ['d2'] }, 'nomail-boss');
        expect(excluded(withExclude)).toEqual([]);
        expect(keysOf(withExclude)).toEqual(keysOf(without));
    });

    it('пользователь вне оргструктуры: результат не меняется', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ departments: ['d2'], excludeMe: true }, 'stranger');
        expect(excluded(res)).toEqual([]);
    });

    it('без excludeMe ничего не исключается', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ departments: ['d2'] }, 'boss');
        expect(excluded(res)).toEqual([]);
    });
});

describe('ResolveCallFilterUseCase: несвязанные', () => {
    it('нет email и email не в звонках, с причинами; связанные остаются', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['anna', 'boris', 'vera'] });
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(keysOf(res)).toEqual(['anna@example.test']);
        expect(res.unlinked.employees).toEqual([
            { id: 'boris', name: 'Борис Безпочтовый', reason: 'no_email' },
            { id: 'vera', name: 'Вера Нетзвонков', reason: 'email_not_in_calls' },
        ]);
        expect(res.unlinked.departmentsWithoutEmailCount).toBe(0);
    });

    it('все связаны: сведений о несвязанных нет', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['anna'] });
        if (res.kind !== 'ok') throw new Error('ожидался ok');
        expect(res.unlinked.isEmpty()).toBe(true);
    });

    it('совпадает только ФИО: сотрудник без email указан несвязанным, звонки по ФИО не берутся', async () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'Отдел', headUserId: null, parentId: null }],
            employees: [
                person({
                    userId: 'boris',
                    fullName: 'Руководитель',
                    email: null,
                    departmentId: 'd1',
                }),
                person({
                    userId: 'anna',
                    fullName: 'Анна',
                    email: 'anna@example.test',
                    departmentId: 'd1',
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ employeeIds: ['boris', 'anna'] });
        if (res.kind !== 'ok') throw new Error('ожидался ok');
        expect(keysOf(res)).toEqual(['anna@example.test']);
        expect(res.unlinked.employees.map((e) => e.id)).toEqual(['boris']);
    });

    it('для отделов только число активных без email', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ departments: ['d1'] });
        if (res.kind !== 'ok') throw new Error('ожидался ok');
        expect(res.unlinked.employees).toEqual([]);
        expect(res.unlinked.departmentsWithoutEmailCount).toBe(1);
        expect(keysOf(res)).toEqual(['anna@example.test']);
        expect(JSON.stringify(res.unlinked)).not.toContain('Борис');
    });

    it('уволенный без email не входит в число отдела', async () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'Отдел', headUserId: null, parentId: null }],
            employees: [
                person({
                    userId: 'a',
                    fullName: 'A',
                    email: 'anna@example.test',
                    departmentId: 'd1',
                }),
                person({
                    userId: 'b',
                    fullName: 'B',
                    email: null,
                    departmentId: 'd1',
                    isActive: false,
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ departments: ['d1'] });
        if (res.kind !== 'ok') throw new Error('ожидался ok');
        expect(res.unlinked.departmentsWithoutEmailCount).toBe(0);
    });

    it('no_linked_employees: никто из заданных id не связан', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['boris', 'vera'] });
        expect(res.kind).toBe('no_linked_employees');
        if (res.kind !== 'no_linked_employees') return;
        expect(res.unlinked.employees.map((e) => e.id)).toEqual(['boris', 'vera']);
    });

    it('no_linked_employees: отдел целиком без email', async () => {
        const org = OrgSnapshot.create({
            departments: [
                { id: 'empty', name: 'Без почты', headUserId: null, parentId: null },
                { id: 'ok', name: 'Обычный', headUserId: null, parentId: null },
            ],
            employees: [
                person({ userId: 'x', fullName: 'X', email: null, departmentId: 'empty' }),
                person({
                    userId: 'y',
                    fullName: 'Y',
                    email: 'anna@example.test',
                    departmentId: 'ok',
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ departments: ['empty'] });
        expect(res.kind).toBe('no_linked_employees');
        if (res.kind === 'no_linked_employees') {
            expect(res.unlinked.departmentsWithoutEmailCount).toBe(1);
        }
    });

    it('no_linked_employees: отдел без связанных, даже если задан employees', async () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'empty', name: 'Без почты', headUserId: null, parentId: null }],
            employees: [
                person({ userId: 'x', fullName: 'X', email: null, departmentId: 'empty' }),
                person({
                    userId: 'y',
                    fullName: 'Y',
                    email: 'anna@example.test',
                    departmentId: 'other',
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ departments: ['empty'], employees: ['Коллега'] });
        expect(res.kind).toBe('no_linked_employees');
    });

    it('org_structure_missing проверяется раньше no_linked_employees', async () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'Отдел', headUserId: null, parentId: null }],
            employees: [
                person({
                    userId: 'x',
                    fullName: 'X',
                    email: 'nobody@example.test',
                    departmentId: 'd1',
                }),
            ],
        });
        const { run } = peopleSetup(org);
        const res = await run.execute({ departments: ['d1'] });
        expect(res).toEqual({ kind: 'org_structure_missing' });
    });

    it('несвязанные не выдают email', async () => {
        const { run } = peopleSetup();
        const res = await run.execute({ employeeIds: ['anna', 'vera'] });
        if (res.kind !== 'ok') throw new Error('ожидался ok');
        expect(JSON.stringify(res.unlinked)).not.toContain('@');
    });
});
