/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { Login } from '../domain/login';
import {
    PasswordResetRequestClosedError,
    PasswordResetRequestNotFoundError,
} from '../domain/errors';
import { PasswordHash } from '../domain/password-hash';
import { PasswordResetComment } from '../domain/password-reset-comment';
import { PasswordResetRequest } from '../domain/password-reset-request';
import { User } from '../domain/user';
import { ListOpenPasswordResetRequestsUseCase } from './list-open-password-reset-requests.use-case';
import { RejectPasswordResetRequestUseCase } from './reject-password-reset-request.use-case';
import {
    FakeDepartments,
    FakeEmployeeQuery,
    FakePasswordResetRequestQuery,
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
    const employees = new FakeEmployeeQuery(users, profiles, new FakeDepartments(profiles));
    const requests = new FakePasswordResetRequests();
    const query = new FakePasswordResetRequestQuery(requests, employees);
    return {
        users,
        sessions,
        requests,
        query,
        list: new ListOpenPasswordResetRequestsUseCase(query),
        reject: new RejectPasswordResetRequestUseCase(requests, query, fakeClock, fakeTx),
    };
}

function addUser(users: FakeUsers, id: string) {
    users.byId.set(
        id,
        User.restore({
            id,
            login: Login.of(id),
            passwordHash: PasswordHash.of('h'),
            mustChangePassword: false,
            isActive: true,
            createdAt: NOW,
            passwordChangedAt: NOW,
        }),
    );
    users.roles.set(id, []);
}

function addRequest(
    s: ReturnType<typeof setup>,
    id: string,
    userId: string,
    createdAt: Date = NOW,
) {
    if (!s.users.byId.has(userId)) addUser(s.users, userId);
    const request = PasswordResetRequest.open({
        id,
        userId,
        comment: PasswordResetComment.fromOptional('помогите'),
        now: createdAt,
    });
    s.requests.byId.set(id, request);
    return request;
}

describe('ListOpenPasswordResetRequestsUseCase', () => {
    it('turns the page into an offset and passes the employee filter', async () => {
        const s = setup();
        addRequest(s, 'r1', 'u1', new Date('2026-01-01T00:00:00Z'));
        addRequest(s, 'r2', 'u2', new Date('2026-01-02T00:00:00Z'));
        addRequest(s, 'r3', 'u3', new Date('2026-01-03T00:00:00Z'));

        const result = await s.list.execute({ limit: 2, page: 1 });

        expect(s.query.listOpen).toHaveBeenCalledWith({
            limit: 2,
            offset: 2,
            employeeId: undefined,
        });
        expect(result.items.map((i) => i.id)).toEqual(['r3']);
        expect(result).toMatchObject({ total: 3, limit: 2, page: 1 });

        const filtered = await s.list.execute({ limit: 10, page: 0, employeeId: 'u2' });
        expect(s.query.listOpen).toHaveBeenLastCalledWith({
            limit: 10,
            offset: 0,
            employeeId: 'u2',
        });
        expect(filtered.items.map((i) => i.id)).toEqual(['r2']);
        expect(filtered.total).toBe(1);
    });
});

describe('RejectPasswordResetRequestUseCase', () => {
    it('rejects an open request without touching the password or sessions', async () => {
        const s = setup();
        addRequest(s, 'r1', 'u1');
        const before = s.users.byId.get('u1');

        const view = await s.reject.execute({ actorId: 'admin1', requestId: 'r1' });

        const stored = s.requests.byId.get('r1');
        expect(stored?.status).toBe('rejected');
        expect(stored?.closedBy).toBe('admin1');
        expect(stored?.closedAt).toEqual(NOW);
        expect(view.status).toBe('rejected');
        expect(view.closedAt).toEqual(NOW);
        expect(s.users.byId.get('u1')).toBe(before);
        expect(s.users.byId.get('u1')?.mustChangePassword).toBe(false);
        expect(s.sessions.byId.size).toBe(0);
    });

    it('answers closed for a completed request and keeps its status', async () => {
        const s = setup();
        const request = addRequest(s, 'r1', 'u1');
        request.complete('admin0', NOW);
        s.requests.save.mockClear();

        await expect(
            s.reject.execute({ actorId: 'admin1', requestId: 'r1' }),
        ).rejects.toBeInstanceOf(PasswordResetRequestClosedError);
        expect(s.requests.byId.get('r1')?.status).toBe('completed');
        expect(s.requests.byId.get('r1')?.closedBy).toBe('admin0');
        expect(s.requests.save).not.toHaveBeenCalled();
    });

    it('answers not found for an unknown id', async () => {
        const s = setup();
        await expect(
            s.reject.execute({ actorId: 'admin1', requestId: 'nope' }),
        ).rejects.toBeInstanceOf(PasswordResetRequestNotFoundError);
        expect(s.requests.save).not.toHaveBeenCalled();
    });
});
