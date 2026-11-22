/* eslint-disable @typescript-eslint/explicit-function-return-type */
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthSession } from '../domain/auth-session';
import {
    EmployeeDismissedError,
    EmployeeNotFoundError,
    OwnPasswordResetForbiddenError,
} from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PasswordResetRequest } from '../domain/password-reset-request';
import type { Role } from '../domain/role';
import { User } from '../domain/user';
import { ResetEmployeePasswordUseCase } from './reset-employee-password.use-case';
import {
    FakeDepartments,
    FakeEmployeeQuery,
    FakePasswordResetRequests,
    FakeProfiles,
    FakeSessions,
    FakeUsers,
    NOW,
    fakeClock,
    fakeHasher,
    fakeTx,
} from './test-doubles';

const ADMIN = 'admin-1';
const TEMP = 'Temp-Secret-42';

function setup() {
    const users = new FakeUsers();
    const sessions = new FakeSessions();
    const requests = new FakePasswordResetRequests();
    const profiles = new FakeProfiles();
    const query = new FakeEmployeeQuery(users, profiles, new FakeDepartments(profiles));
    const generator = { generate: vi.fn(() => TEMP) };
    const logger = { setContext: vi.fn(), info: vi.fn() };
    const useCase = new ResetEmployeePasswordUseCase(
        users,
        sessions,
        requests,
        query,
        fakeHasher,
        generator,
        fakeClock,
        fakeTx,
        logger as unknown as PinoLogger,
    );
    return { users, sessions, requests, generator, logger, useCase };
}

function addUser(users: FakeUsers, id: string, roles: Role[] = [], active = true) {
    users.byId.set(
        id,
        User.restore({
            id,
            login: Login.of(id),
            passwordHash: PasswordHash.of('old-hash'),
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

function addRequest(requests: FakePasswordResetRequests, userId: string) {
    const request = PasswordResetRequest.open({ id: 'req-1', userId, comment: null, now: NOW });
    requests.byId.set(request.id, request);
    return request;
}

describe('ResetEmployeePasswordUseCase', () => {
    it('reads the user under a row lock, so a concurrent dismissal is not rolled back', async () => {
        const { users, useCase } = setup();
        addUser(users, 'u1');
        // The stored user is active; only the locked read sees the committed dismissal.
        users.findByIdForUpdate.mockResolvedValue(
            User.restore({
                id: 'u1',
                login: Login.of('u1'),
                passwordHash: PasswordHash.of('old-hash'),
                mustChangePassword: false,
                isActive: false,
                createdAt: NOW,
                passwordChangedAt: NOW,
            }),
        );

        await expect(useCase.execute({ actorId: ADMIN, userId: 'u1' })).rejects.toBeInstanceOf(
            EmployeeDismissedError,
        );
        expect(users.findByIdForUpdate).toHaveBeenCalledWith('u1');
        expect(users.findById).not.toHaveBeenCalled();
        expect(users.save).not.toHaveBeenCalled();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('with an open request: new hash, must change, sessions revoked, request completed by the admin', async () => {
        const { users, sessions, requests, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        addUser(users, 'ivan');
        const mine = addSession(sessions, 's1', 'ivan');
        const request = addRequest(requests, 'ivan');

        const result = await useCase.execute({ actorId: ADMIN, userId: 'ivan' });

        expect(result.temporaryPassword).toBe(TEMP);
        expect(result.employee.id).toBe('ivan');
        const user = users.byId.get('ivan');
        expect(user?.mustChangePassword).toBe(true);
        expect(user?.passwordHash.value).toBe(`hash:${TEMP}`);
        expect(mine.isRevoked()).toBe(true);
        expect(request.status).toBe('completed');
        expect(request.closedBy).toBe(ADMIN);
    });

    it('without a request: the same reset, no request appears', async () => {
        const { users, sessions, requests, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        addUser(users, 'ivan');
        const mine = addSession(sessions, 's1', 'ivan');

        const result = await useCase.execute({ actorId: ADMIN, userId: 'ivan' });

        expect(result.temporaryPassword).toBe(TEMP);
        expect(users.byId.get('ivan')?.mustChangePassword).toBe(true);
        expect(users.byId.get('ivan')?.passwordHash.value).toBe(`hash:${TEMP}`);
        expect(mine.isRevoked()).toBe(true);
        expect(requests.byId.size).toBe(0);
        expect(requests.save).not.toHaveBeenCalled();
    });

    it('hashes before the transaction and locks the user, then sessions, then the request', async () => {
        const { users, sessions, requests, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        addUser(users, 'ivan');
        addRequest(requests, 'ivan');
        const order: string[] = [];
        fakeHasher.hash.mockImplementationOnce((plain: string) => {
            order.push(`hash:${String(fakeTx.isInTransaction())}`);
            return Promise.resolve(PasswordHash.of(`hash:${plain}`));
        });
        users.findByIdForUpdate.mockImplementationOnce((id: string) => {
            order.push('user lock');
            return Promise.resolve(users.byId.get(id) ?? null);
        });
        sessions.revokeAllForUser.mockImplementationOnce(() => {
            order.push('sessions');
            return Promise.resolve();
        });
        users.save.mockImplementationOnce(() => {
            order.push('user save');
            return Promise.resolve();
        });
        requests.findOpenByUserIdForUpdate.mockImplementationOnce(() => {
            order.push('request');
            return Promise.resolve(null);
        });

        await useCase.execute({ actorId: ADMIN, userId: 'ivan' });

        expect(order).toEqual(['hash:false', 'user lock', 'sessions', 'user save', 'request']);
    });

    it('refuses a reset of the own password before any action', async () => {
        const { users, sessions, generator, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        const own = addSession(sessions, 's1', ADMIN);

        await expect(useCase.execute({ actorId: ADMIN, userId: ADMIN })).rejects.toBeInstanceOf(
            OwnPasswordResetForbiddenError,
        );

        expect(generator.generate).not.toHaveBeenCalled();
        expect(own.isRevoked()).toBe(false);
        expect(users.byId.get(ADMIN)?.mustChangePassword).toBe(false);
    });

    it('refuses a dismissed employee and changes nothing', async () => {
        const { users, sessions, requests, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        addUser(users, 'ivan', [], false);
        const mine = addSession(sessions, 's1', 'ivan');

        await expect(useCase.execute({ actorId: ADMIN, userId: 'ivan' })).rejects.toBeInstanceOf(
            EmployeeDismissedError,
        );

        expect(mine.isRevoked()).toBe(false);
        expect(sessions.revokeAllForUser).not.toHaveBeenCalled();
        expect(users.byId.get('ivan')?.passwordHash.value).toBe('old-hash');
        expect(users.byId.get('ivan')?.mustChangePassword).toBe(false);
        expect(users.save).not.toHaveBeenCalled();
        expect(requests.save).not.toHaveBeenCalled();
    });

    it('rejects an unknown employee with EmployeeNotFoundError', async () => {
        const { users, useCase } = setup();
        addUser(users, ADMIN, ['admin']);

        await expect(useCase.execute({ actorId: ADMIN, userId: 'ghost' })).rejects.toBeInstanceOf(
            EmployeeNotFoundError,
        );
    });

    it('logs the reset with admin, employee and request, never the password or the hash', async () => {
        const { users, requests, logger, useCase } = setup();
        addUser(users, ADMIN, ['admin']);
        addUser(users, 'ivan');
        addRequest(requests, 'ivan');

        await useCase.execute({ actorId: ADMIN, userId: 'ivan' });

        expect(logger.info).toHaveBeenCalledWith(
            { adminId: ADMIN, userId: 'ivan', passwordResetRequestId: 'req-1' },
            'Password reset by admin',
        );
        const logged = JSON.stringify(logger.info.mock.calls);
        expect(logged).not.toContain(TEMP);
        expect(logged).not.toContain(`hash:${TEMP}`);
    });
});
