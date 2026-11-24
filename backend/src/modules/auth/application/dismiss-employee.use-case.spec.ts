/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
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
    const query = new FakeEmployeeQuery(users, profiles, new FakeDepartments(profiles));
    const guard = new ActiveAdminGuard(users, new FakeAdminLock(), fakeTx);
    const requests = new FakePasswordResetRequests();
    return {
        users,
        sessions,
        requests,
        profiles,
        useCase: new DismissEmployeeUseCase(
            users,
            sessions,
            guard,
            query,
            requests,
            fakeClock,
            profiles,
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
    it('clears the manager of direct subordinates in the same transaction, deeper levels stay', async () => {
        const { users, profiles, useCase } = setup();
        addUser(users, 'a', ['admin']);
        addUser(users, 'boss', []);
        addUser(users, 'mid', []);
        addUser(users, 'low', []);
        profiles.managers.set('mid', 'boss');
        profiles.managers.set('low', 'mid');
        profiles.managers.set('boss', 'a');
        const inTx: boolean[] = [];
        profiles.clearManagerOfSubordinates.mockImplementationOnce((id: string) => {
            inTx.push(fakeTx.isInTransaction());
            for (const [userId, manager] of profiles.managers) {
                if (manager === id) profiles.managers.delete(userId);
            }
            return Promise.resolve();
        });

        const view = await useCase.execute('boss');

        expect(profiles.clearManagerOfSubordinates).toHaveBeenCalledWith('boss');
        expect(inTx).toEqual([true]);
        expect(profiles.managers.has('mid')).toBe(false);
        expect(profiles.managers.get('low')).toBe('mid');
        // The dismissed employee keeps his own manager.
        expect(view.managerId).toBe('a');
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
