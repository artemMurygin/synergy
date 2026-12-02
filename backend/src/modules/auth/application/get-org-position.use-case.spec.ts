import { describe, expect, it } from 'vitest';
import { EmployeeNotFoundError } from '../domain/errors';
import { GetOrgPositionUseCase } from './get-org-position.use-case';
import { node, orgFixture, type OrgFixture } from './org-fixture';

function setup(): OrgFixture & { useCase: GetOrgPositionUseCase } {
    const fixture = orgFixture();
    fixture.addDepartment('d-dir', 'Дирекция');
    fixture.addDepartment('d-cc', 'Колл-центр', undefined, 'boss');
    fixture.addDepartment('d-s6', 'Отдел продаж 6', 'd-cc');
    fixture.addUser('boss', 'Начальников', 'd-dir');
    fixture.addUser('m1', 'Алексеев', 'd-cc');
    fixture.addUser('m2', 'Борисов', 'd-s6');
    fixture.addUser('rank', 'Рядовой', 'd-s6');
    fixture.addUser('nodept', 'Безотдельный');
    fixture.reader.headed.set('boss', [
        node('d-cc', 'Колл-центр', null, true),
        node('d-s6', 'Отдел продаж 6', 'd-cc', false),
    ]);
    return { ...fixture, useCase: new GetOrgPositionUseCase(fixture.query, fixture.reader) };
}

describe('GetOrgPositionUseCase', () => {
    it('describes a head: headed subtree, own department apart, subordinates without himself', async () => {
        const { useCase } = setup();

        const view = await useCase.execute('boss');

        expect(view.isHead).toBe(true);
        expect(view.department).toEqual({ id: 'd-dir', name: 'Дирекция' });
        expect(view.myDepartments).toEqual([
            {
                departmentId: 'd-cc',
                name: 'Колл-центр',
                departmentIds: ['d-cc', 'd-s6'],
                departmentNames: ['Колл-центр', 'Отдел продаж 6'],
            },
        ]);
        expect(view.subordinateCount).toBe(3);
    });

    it('takes the manager from the employee card', async () => {
        const { useCase, query } = setup();

        const view = await useCase.execute('m1');
        const card = await query.findById('m1');

        expect(view.manager).toEqual(card?.manager);
        expect(view.manager).toEqual({ id: 'boss', fullName: 'Начальников Иван' });
    });

    it('gives an ordinary employee his own department, no subordinates and no reader count call', async () => {
        const { useCase, reader } = setup();

        const view = await useCase.execute('rank');

        expect(view.isHead).toBe(false);
        expect(view.subordinateCount).toBe(0);
        expect(view.myDepartments).toEqual([
            {
                departmentId: 'd-s6',
                name: 'Отдел продаж 6',
                departmentIds: ['d-s6'],
                departmentNames: ['Отдел продаж 6'],
            },
        ]);
        expect(reader.listActiveEmployees).not.toHaveBeenCalled();
    });

    it('has no variants and no manager for an employee without a department', async () => {
        const { useCase } = setup();

        const view = await useCase.execute('nodept');

        expect(view).toEqual({
            department: null,
            manager: null,
            isHead: false,
            myDepartments: [],
            subordinateCount: 0,
        });
    });

    it('lists several independent headed departments as separate variants', async () => {
        const { useCase, reader, addDepartment } = setup();
        addDepartment('d-b', 'Бэк-офис');
        reader.headed.set('boss', [
            node('d-cc', 'Колл-центр', null, true),
            node('d-b', 'Бэк-офис', null, true),
        ]);

        const view = await useCase.execute('boss');

        expect(view.myDepartments.map((o) => o.departmentId)).toEqual(['d-b', 'd-cc']);
    });

    it('fails for an unknown user', async () => {
        const { useCase } = setup();

        await expect(useCase.execute('ghost')).rejects.toBeInstanceOf(EmployeeNotFoundError);
    });
});
