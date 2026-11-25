/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { Department } from '../domain/department';
import { DepartmentName } from '../domain/department-name';
import { AuthSession } from '../domain/auth-session';
import { EmployeeNotFoundError, LastAdminError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PasswordResetRequest } from '../domain/password-reset-request';
import type { Role } from '../domain/role';
import { User } from '../domain/user';
import { ActiveAdminGuard } from './active-admin-guard';
import { DismissEmployeeUseCase } from './dismiss-employee.use-case';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakePasswordResetRequests,
    FakeProfiles,
    FakeSessions,
    FakeUsers,
    NOW,
    fakeClock,
    fakeTx,
} from './test-doubles';

function setup() {
    const users = new FakeUsers();
    const sessions = new FakeSessions();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const query = new FakeEmployeeQuery(users, profiles, departments);
    const guard = new ActiveAdminGuard(users, new FakeAdminLock(), fakeTx);
    const requests = new FakePasswordResetRequests();
    return {
        users,
        sessions,
        requests,
        profiles,
        departments,
        useCase: new DismissEmployeeUseCase(
            users,
            sessions,
            guard,
            query,
            requests,
            fakeClock,
            departments,
        ),
    };
}

function addUser(users: FakeUsers, id: string, roles: Role[], active = true) {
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
    users.roles.set(id, roles);
}

function addSession(sessions: FakeSessions, id: string, userId: string) {
    const session = AuthSession.restore({
        id,
        userId,
        createdAt: NOW,
        revokedAt: null,
        tokens: [],
    });
    sessions.byId.set(id, session);
    return session;
}

describe('DismissEmployeeUseCase', () => {
    it('clears the headship of the dismissed employee in the same transaction', async () => {
        const { users, departments, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'boss', []);
        departments.byId.set(
            'd1',
            Department.restore({
                id: 'd1',
                name: DepartmentName.of('Отдел 1'),
                headUserId: 'boss',
            }),
        );
        departments.byId.set(
            'd2',
            Department.restore({
                id: 'd2',
                name: DepartmentName.of('Отдел 2'),
                headUserId: 'boss',
            }),
        );
        departments.byId.set(
            'd3',
            Department.restore({ id: 'd3', name: DepartmentName.of('Отдел 3'), headUserId: 'a' }),
        );
        const inTx: boolean[] = [];
        const original = departments.clearHeadOf.getMockImplementation();
        departments.clearHeadOf.mockImplementationOnce((id: string) => {
            inTx.push(fakeTx.isInTransaction());
            return original ? original(id) : Promise.resolve();
        });

        await useCase.execute('boss');

        expect(departments.clearHeadOf).toHaveBeenCalledWith('boss');
        expect(inTx).toEqual([true]);
        expect(departments.byId.get('d1')?.headUserId).toBeUndefined();
        expect(departments.byId.get('d2')?.headUserId).toBeUndefined();
        expect(departments.byId.get('d3')?.headUserId).toBe('a');
    });

    it('a repeated dismissal is idempotent and does not touch the headship again', async () => {
        const { users, departments, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'boss', [], false);

        await useCase.execute('boss');

        expect(departments.clearHeadOf).not.toHaveBeenCalled();
    });

    it('deactivates the employee and revokes all their sessions in one transaction', async () => {
        const { users, sessions, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', ['developer']);
        const inTx: boolean[] = [];
        users.setActive.mockImplementationOnce((id: string, active: boolean) => {
            inTx.push(fakeTx.isInTransaction());
            const user = users.byId.get(id);
            if (user && !active) user.deactivate();
            return Promise.resolve();
        });
        sessions.revokeAllForUser.mockImplementationOnce(() => {
            inTx.push(fakeTx.isInTransaction());
            return Promise.resolve();
        });

        const view = await useCase.execute('ivan');

        expect(view.isActive).toBe(false);
        expect(users.setActive).toHaveBeenCalledWith('ivan', false);
        expect(sessions.revokeAllForUser).toHaveBeenCalledWith('ivan');
        expect(inTx).toEqual([true, true]);
    });

    it('locks the user row before sessions, like the password reset does', async () => {
        const { users, sessions, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', []);
        const order: string[] = [];
        users.findByIdForUpdate.mockImplementationOnce((id: string) => {
            order.push('user lock');
            return Promise.resolve(users.byId.get(id) ?? null);
        });
        sessions.revokeAllForUser.mockImplementationOnce(() => {
            order.push('sessions');
            return Promise.resolve();
        });
        users.setActive.mockImplementationOnce(() => {
            order.push('user');
            return Promise.resolve();
        });

        await useCase.execute('ivan');

        expect(order).toEqual(['user lock', 'sessions', 'user']);
        expect(users.findById).not.toHaveBeenCalled();
    });

    it('actually revokes the sessions of the employee only', async () => {
        const { users, sessions, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', []);
        addUser(users, 'petr', []);
        const mine = addSession(sessions, 's1', 'ivan');
        const other = addSession(sessions, 's2', 'petr');

        await useCase.execute('ivan');

        expect(mine.isRevoked()).toBe(true);
        expect(other.isRevoked()).toBe(false);
    });

    it('refuses to dismiss the last active admin and leaves them active', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', ['admin']);

        await expect(useCase.execute('a')).rejects.toBeInstanceOf(LastAdminError);
    });

    it('allows dismissing an admin while a second active admin exists', async () => {
        const { users, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'b', ['admin']);

        const view = await useCase.execute('a');

        expect(view.isActive).toBe(false);
    });

    it('is idempotent: a repeated dismissal succeeds without changes', async () => {
        const { users, sessions, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', [], false);

        const view = await useCase.execute('ivan');

        expect(view.isActive).toBe(false);
        expect(users.setActive).not.toHaveBeenCalled();
        expect(sessions.revokeAllForUser).not.toHaveBeenCalled();
    });

    it('cancels the open password reset request without an admin as closer', async () => {
        const { users, requests, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', []);
        const request = PasswordResetRequest.open({
            id: 'r1',
            userId: 'ivan',
            comment: null,
            now: NOW,
        });
        requests.byId.set('r1', request);

        await useCase.execute('ivan');

        expect(request.status).toBe('cancelled');
        expect(request.closedBy).toBeNull();
        expect(request.closedAt).toEqual(NOW);
    });

    it('changes nothing in requests when there is no open one', async () => {
        const { users, requests, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', []);

        await useCase.execute('ivan');

        expect(requests.save).not.toHaveBeenCalled();
    });

    it('a repeated dismissal does not touch an already closed request', async () => {
        const { users, requests, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'ivan', [], false);
        const request = PasswordResetRequest.restore({
            id: 'r1',
            userId: 'ivan',
            status: 'cancelled',
            comment: null,
            createdAt: NOW,
            lastRequestedAt: NOW,
            closedAt: NOW,
            closedBy: null,
        });
        requests.byId.set('r1', request);

        await useCase.execute('ivan');

        expect(requests.findOpenByUserIdForUpdate).not.toHaveBeenCalled();
        expect(requests.save).not.toHaveBeenCalled();
        expect(request.status).toBe('cancelled');
    });

    it('rejects an unknown employee with EmployeeNotFoundError', async () => {
        const { useCase } = setup();

        await expect(useCase.execute('ghost')).rejects.toBeInstanceOf(EmployeeNotFoundError);
    });
});
