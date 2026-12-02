import { describe, expect, it } from 'vitest';
import { ListDepartmentMembersUseCase } from './list-department-members.use-case';
import { orgFixture } from './org-fixture';

describe('ListDepartmentMembersUseCase', () => {
    it('returns members of exactly the given departments and reports unknown ones', async () => {
        const { reader, addDepartment, addUser } = orgFixture();
        addDepartment('d1', 'Один');
        addDepartment('d2', 'Два');
        addUser('a', 'Альфа', 'd1');
        addUser('b', 'Бета', 'd2');
        const useCase = new ListDepartmentMembersUseCase(reader);

        const result = await useCase.execute(['d1', 'ghost']);

        expect(result).toEqual({ memberIds: ['a'], unknownDepartmentIds: ['ghost'] });
    });

    it('does not read anything for an empty list of departments', async () => {
        const { reader } = orgFixture();
        const useCase = new ListDepartmentMembersUseCase(reader);

        expect(await useCase.execute([])).toEqual({ memberIds: [], unknownDepartmentIds: [] });
    });
});
