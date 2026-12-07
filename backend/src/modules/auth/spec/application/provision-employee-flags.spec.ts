/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { Login } from '../../domain/login';
import { PersonName } from '../../domain/person-name';
import { ProvisionEmployee } from '../../application/provision-employee';
import {
    FakeDepartments,
    FakeProfiles,
    FakeUsers,
    fakeClock,
    fakeHasher,
} from '../../application/test-doubles';
import { Department } from '../../domain/department';
import { DepartmentName } from '../../domain/department-name';

function setup() {
    const users = new FakeUsers();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const service = new ProvisionEmployee(
        users,
        profiles,
        departments,
        fakeHasher,
        { generate: () => 'generated' },
        fakeClock,
    );
    return { users, profiles, departments, service };
}

const name = () => PersonName.of({ lastName: 'Иванов', firstName: 'Иван' });

describe('ProvisionEmployee flags', () => {
    it('defaults to mustChangePassword and active', async () => {
        const { users, service } = setup();

        const { userId } = await service.execute({ login: Login.of('a'), name: name(), roles: [] });

        expect(users.byId.get(userId)?.mustChangePassword).toBe(true);
        expect(users.byId.get(userId)?.isActive).toBe(true);
    });

    it('applies given mustChangePassword and isActive, keeping profile and department', async () => {
        const { users, profiles, departments, service } = setup();
        await departments.save(Department.create({ id: 'dev', name: DepartmentName.of('Dev') }));

        const { userId } = await service.execute({
            login: Login.of('b'),
            name: name(),
            departmentId: 'dev',
            roles: [],
            mustChangePassword: false,
            isActive: false,
        });

        const user = users.byId.get(userId);
        expect(user?.mustChangePassword).toBe(false);
        expect(user?.isActive).toBe(false);
        expect(profiles.byUserId.get(userId)?.name.lastName).toBe('Иванов');
        expect(profiles.byUserId.get(userId)?.departmentId).toBe('dev');
    });
});
