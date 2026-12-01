import { describe, expect, it } from 'vitest';
import { DepartmentChoiceRequiredError, DepartmentNotFoundError } from '../domain/errors';
import { ListOrgEmployeesUseCase } from './list-org-employees.use-case';
import { node, orgFixture, type OrgFixture } from './org-fixture';

function setup(): OrgFixture & { useCase: ListOrgEmployeesUseCase } {
    const fixture = orgFixture();
    fixture.addDepartment('d-dir', 'Дирекция');
    fixture.addDepartment('d-cc', 'Колл-центр', undefined, 'boss');
    fixture.addDepartment('d-s6', 'Отдел продаж 6', 'd-cc');
    fixture.addDepartment('d-other', 'Чужой отдел');
    fixture.addUser('boss', 'Начальников', 'd-cc');
    fixture.addUser('m1', 'Алексеев', 'd-cc');
    fixture.addUser('m2', 'Борисов', 'd-s6');
    fixture.addUser('rank', 'Рядовой', 'd-s6');
    fixture.addUser('alien', 'Чужой', 'd-other');
    fixture.addUser('dir', 'Директоров', 'd-dir');
    fixture.reader.headed.set('boss', [
        node('d-cc', 'Колл-центр', null, true),
        node('d-s6', 'Отдел продаж 6', 'd-cc', false),
    ]);
    return { ...fixture, useCase: new ListOrgEmployeesUseCase(fixture.query, fixture.reader) };
}

const base = { limit: 50, page: 0 } as const;

describe('ListOrgEmployeesUseCase', () => {
    it('subordinates: everyone in the headed subtree except the user', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('boss', { ...base, scope: 'subordinates' });

        expect(page.employees.map((e) => e.id)).toEqual(['m1', 'm2', 'rank']);
        expect(page.total).toBe(3);
        expect(page.hasMore).toBe(false);
    });

    it('subordinates: an ordinary employee has none', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('rank', { ...base, scope: 'subordinates' });

        expect(page).toEqual({ employees: [], total: 0, hasMore: false });
    });

    it('department: a headed department comes with nested ones, the head included', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('boss', {
            ...base,
            scope: 'department',
            departmentId: 'd-cc',
        });

        expect(page.employees.map((e) => e.id)).toEqual(['m1', 'm2', 'boss', 'rank']);
        expect(page.total).toBe(4);
    });

    it('department: a nested department of the headed tree is available on its own', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('boss', {
            ...base,
            scope: 'department',
            departmentId: 'd-s6',
        });

        expect(page.employees.map((e) => e.id).sort()).toEqual(['m2', 'rank']);
    });

    it('department: the own department of an ordinary employee has no nested ones', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('dir', {
            ...base,
            scope: 'department',
            departmentId: 'd-dir',
        });

        expect(page.employees.map((e) => e.id)).toEqual(['dir']);
    });

    it('department: an inaccessible department is the same as a missing one', async () => {
        const { useCase } = setup();

        await expect(
            useCase.execute('rank', { ...base, scope: 'department', departmentId: 'd-cc' }),
        ).rejects.toBeInstanceOf(DepartmentNotFoundError);
        await expect(
            useCase.execute('boss', { ...base, scope: 'department', departmentId: 'd-other' }),
        ).rejects.toBeInstanceOf(DepartmentNotFoundError);
        await expect(
            useCase.execute('boss', { ...base, scope: 'department', departmentId: 'nope' }),
        ).rejects.toBeInstanceOf(DepartmentNotFoundError);
    });

    it('department without departmentId: the only variant is taken', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('boss', { ...base, scope: 'department' });

        expect(page.total).toBe(4);
    });

    it('department without departmentId: several variants require a choice', async () => {
        const { useCase, reader } = setup();
        reader.headed.set('boss', [
            node('d-cc', 'Колл-центр', null, true),
            node('d-other', 'Чужой отдел', null, true),
        ]);

        await expect(
            useCase.execute('boss', { ...base, scope: 'department' }),
        ).rejects.toBeInstanceOf(DepartmentChoiceRequiredError);
    });

    it('department without departmentId and without own department is not found', async () => {
        const { useCase, addUser } = setup();
        addUser('lonely', 'Одинокий');

        await expect(
            useCase.execute('lonely', { ...base, scope: 'department' }),
        ).rejects.toBeInstanceOf(DepartmentNotFoundError);
    });

    it('pages the result and reports hasMore', async () => {
        const { useCase } = setup();

        const first = await useCase.execute('boss', {
            scope: 'subordinates',
            limit: 2,
            page: 0,
        });
        const second = await useCase.execute('boss', {
            scope: 'subordinates',
            limit: 2,
            page: 1,
        });

        expect(first.employees).toHaveLength(2);
        expect(first.hasMore).toBe(true);
        expect(second.employees).toHaveLength(1);
        expect(second.hasMore).toBe(false);
        expect(first.total).toBe(3);
    });

    it('passes the name query to the reader', async () => {
        const { useCase } = setup();

        const page = await useCase.execute('boss', {
            ...base,
            scope: 'subordinates',
            query: 'борисов',
        });

        expect(page.employees.map((e) => e.id)).toEqual(['m2']);
    });
});
