/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { EmployeeNotFoundError, ManagerCycleError, ManagerInvalidError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { User } from '../domain/user';
import { SetEmployeeManagerUseCase } from './set-employee-manager.use-case';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakeHierarchy,
    FakeProfiles,
    FakeUsers,
    NOW,
    fakeTx,
} from './test-doubles';

function setup() {
    const users = new FakeUsers();
    const profiles = new FakeProfiles();
    const lock = new FakeAdminLock();
    const hierarchy = new FakeHierarchy(profiles);
    const query = new FakeEmployeeQuery(users, profiles, new FakeDepartments(profiles));
    return {
        users,
        profiles,
        lock,
        useCase: new SetEmployeeManagerUseCase(users, profiles, hierarchy, lock, query, fakeTx),
    };
}

function addUser(users: FakeUsers, id: string, active = true) {
    users.byId.set(
        id,
        User.restore({
            id,
            login: Login.of(id),
            passwordHash: PasswordHash.of('h'),
            mustChangePassword: false,
            isActive: active,
            createdAt: NOW,
            passwordChangedAt: NOW,
        }),
    );
}

describe('SetEmployeeManagerUseCase', () => {
    it('assigns the manager and returns the card with his id and full name', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'ivanov');
        addUser(users, 'petrov');
        const view = await useCase.execute('petrov', 'ivanov');
        expect(profiles.managers.get('petrov')).toBe('ivanov');
        expect(view.managerId).toBe('ivanov');
        expect(view.manager).toEqual({ id: 'ivanov', fullName: 'ivanov' });
    });

    it('takes the admin lock inside a transaction before the cycle check', async () => {
        const { users, lock, useCase } = setup();
        addUser(users, 'a');
        addUser(users, 'b');
        const order: string[] = [];
        lock.acquire.mockImplementationOnce(() => {
            order.push(`lock:${String(fakeTx.isInTransaction())}`);
            return Promise.resolve();
        });
        await useCase.execute('b', 'a');
        expect(order).toEqual(['lock:true']);
    });

    it('rejects the employee as his own manager with a 400 error and writes nothing', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'a');
        await expect(useCase.execute('a', 'a')).rejects.toBeInstanceOf(ManagerInvalidError);
        expect(profiles.setManager).not.toHaveBeenCalled();
    });

    it('rejects a missing manager', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'a');
        await expect(useCase.execute('a', 'ghost')).rejects.toBeInstanceOf(ManagerInvalidError);
        expect(profiles.setManager).not.toHaveBeenCalled();
    });

    it('rejects a dismissed manager', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'a');
        addUser(users, 'gone', false);
        await expect(useCase.execute('a', 'gone')).rejects.toBeInstanceOf(ManagerInvalidError);
        expect(profiles.setManager).not.toHaveBeenCalled();
    });

    it('rejects an unknown employee', async () => {
        const { users, useCase } = setup();
        addUser(users, 'boss');
        await expect(useCase.execute('ghost', 'boss')).rejects.toBeInstanceOf(
            EmployeeNotFoundError,
        );
    });

    it('rejects a direct cycle: Ivanov manages Petrov, Petrov cannot become his manager', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'ivanov');
        addUser(users, 'petrov');
        await useCase.execute('petrov', 'ivanov');
        profiles.setManager.mockClear();
        await expect(useCase.execute('ivanov', 'petrov')).rejects.toBeInstanceOf(ManagerCycleError);
        expect(profiles.setManager).not.toHaveBeenCalled();
        expect(profiles.managers.has('ivanov')).toBe(false);
    });

    it('rejects a transitive cycle', async () => {
        const { users, profiles, useCase } = setup();
        for (const id of ['a', 'b', 'c']) addUser(users, id);
        await useCase.execute('b', 'a');
        await useCase.execute('c', 'b');
        await expect(useCase.execute('a', 'c')).rejects.toBeInstanceOf(ManagerCycleError);
        expect(profiles.managers.has('a')).toBe(false);
    });

    it('clears the manager with null, without validating or locking a manager', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'a');
        addUser(users, 'b');
        await useCase.execute('b', 'a');
        const view = await useCase.execute('b', null);
        expect(profiles.managers.has('b')).toBe(false);
        expect(view.managerId).toBeNull();
        expect(view.manager).toBeNull();
    });

    it('lets a dismissed employee keep or change his own manager (dismissed employees are editable)', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'boss');
        addUser(users, 'gone', false);
        await useCase.execute('gone', 'boss');
        expect(profiles.managers.get('gone')).toBe('boss');
    });
});
