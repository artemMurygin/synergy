/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../shared/ddd';
import { PasswordResetRequestedEvent } from '../contracts/password-reset-requested.event';
import { PasswordResetRequestAlreadyOpenError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PasswordResetComment } from '../domain/password-reset-comment';
import { PasswordResetRequest } from '../domain/password-reset-request';
import { User } from '../domain/user';
import { SubmitPasswordResetRequestUseCase } from './submit-password-reset-request.use-case';
import { FakePasswordResetRequests, FakeUsers, NOW, fakeClock, fakeTx } from './test-doubles';

function setup() {
    const users = new FakeUsers();
    const requests = new FakePasswordResetRequests();
    const published: DomainEvent[] = [];
    const events = {
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    };
    const useCase = new SubmitPasswordResetRequestUseCase(
        users,
        requests,
        fakeTx,
        events,
        fakeClock,
    );
    return { users, requests, published, events, useCase };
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

const LATER = new Date('2026-01-02T00:00:00Z');

describe('SubmitPasswordResetRequestUseCase', () => {
    it('opens a request and publishes one event for the first request', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');

        await useCase.execute({ login: 'ivanov', comment: 'forgot' });

        const [request] = [...requests.byId.values()];
        expect(requests.byId.size).toBe(1);
        expect(request.status).toBe('open');
        expect(request.userId).toBe('ivanov');
        expect(request.comment?.value).toBe('forgot');
        expect(published).toHaveLength(1);
        const event = published[0] as PasswordResetRequestedEvent;
        expect(event).toBeInstanceOf(PasswordResetRequestedEvent);
        expect(event.requestId).toBe(request.id);
        expect(event.userId).toBe('ivanov');
        expect(event.requestedAt).toBe(NOW.toISOString());
    });

    it('touches the open request with a new comment and publishes nothing', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');
        await useCase.execute({ login: 'ivanov', comment: 'first' });
        const clock = { now: () => LATER };
        const again = new SubmitPasswordResetRequestUseCase(
            users,
            requests,
            fakeTx,
            { publish: vi.fn(() => Promise.resolve()) },
            clock,
        );

        await again.execute({ login: 'ivanov', comment: 'second' });

        expect(requests.byId.size).toBe(1);
        const [request] = [...requests.byId.values()];
        expect(request.comment?.value).toBe('second');
        expect(request.lastRequestedAt).toEqual(LATER);
        expect(request.createdAt).toEqual(NOW);
        expect(published).toHaveLength(1);
    });

    it('keeps the previous comment when the repeated request has none', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');
        await useCase.execute({ login: 'ivanov', comment: 'first' });

        await useCase.execute({ login: 'ivanov' });

        const [request] = [...requests.byId.values()];
        expect(request.comment?.value).toBe('first');
        expect(published).toHaveLength(1);
    });

    it('touches the request that won the race, without an event', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');
        const winner = PasswordResetRequest.open({
            id: 'winner',
            userId: 'ivanov',
            comment: PasswordResetComment.fromOptional('old'),
            now: NOW,
        });
        requests.findOpenByUserIdForUpdate
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(winner);
        requests.save.mockRejectedValueOnce(new PasswordResetRequestAlreadyOpenError());
        requests.save.mockImplementation(() => Promise.resolve());

        await expect(useCase.execute({ login: 'ivanov', comment: 'new' })).resolves.toBeUndefined();

        expect(winner.comment?.value).toBe('new');
        expect(requests.save).toHaveBeenLastCalledWith(winner);
        expect(published).toHaveLength(0);
    });

    it('opens a new request and publishes an event after the previous one was rejected', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');
        await useCase.execute({ login: 'ivanov' });
        const [first] = [...requests.byId.values()];
        first.reject('admin', NOW);

        await useCase.execute({ login: 'ivanov' });

        expect(requests.byId.size).toBe(2);
        expect([...requests.byId.values()].filter((r) => r.status === 'open')).toHaveLength(1);
        expect(published).toHaveLength(2);
    });

    it.each([['unknown'], ['a b'], ['']])('ignores the login %j', async (login) => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov');

        await expect(useCase.execute({ login })).resolves.toBeUndefined();

        expect(requests.save).not.toHaveBeenCalled();
        expect(published).toHaveLength(0);
    });

    it('ignores a dismissed employee', async () => {
        const { users, requests, published, useCase } = setup();
        addUser(users, 'ivanov', false);

        await useCase.execute({ login: 'ivanov' });

        expect(requests.save).not.toHaveBeenCalled();
        expect(published).toHaveLength(0);
    });

    it('checks the activity under the user row lock: a dismissal committed meanwhile opens nothing', async () => {
        const { users, requests, events, useCase } = setup();
        addUser(users, 'ivanov');
        users.findByIdForUpdate.mockImplementationOnce((id: string) => {
            expect(fakeTx.isInTransaction()).toBe(true);
            const dismissed = users.byId.get(id);
            dismissed?.deactivate();
            return Promise.resolve(dismissed ?? null);
        });

        await useCase.execute({ login: 'ivanov', comment: 'forgot' });

        expect(users.findByIdForUpdate).toHaveBeenCalledWith('ivanov');
        expect(requests.byId.size).toBe(0);
        expect(requests.save).not.toHaveBeenCalled();
        expect(events.publish).not.toHaveBeenCalled();
    });

    it('locks the user row before the open request', async () => {
        const { users, requests, useCase } = setup();
        addUser(users, 'ivanov');
        const order: string[] = [];
        users.findByIdForUpdate.mockImplementationOnce((id: string) => {
            order.push('user');
            return Promise.resolve(users.byId.get(id) ?? null);
        });
        requests.findOpenByUserIdForUpdate.mockImplementationOnce(() => {
            order.push('request');
            return Promise.resolve(null);
        });

        await useCase.execute({ login: 'ivanov' });

        expect(order).toEqual(['user', 'request']);
    });

    it('finds the employee regardless of case and spaces', async () => {
        const { users, requests, useCase } = setup();
        addUser(users, 'ivanov');

        await useCase.execute({ login: ' IVANOV ' });

        expect(requests.byId.size).toBe(1);
    });

    it('lets infrastructure errors through', async () => {
        const { users, useCase } = setup();
        addUser(users, 'ivanov');
        users.findByLogin.mockRejectedValueOnce(new Error('db down'));

        await expect(useCase.execute({ login: 'ivanov' })).rejects.toThrow('db down');
    });
});
