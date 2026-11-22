import { beforeEach, describe, expect, it } from 'vitest';
import { PasswordResetRequestedEvent } from '../../auth/contracts/password-reset-requested.event';
import { NotificationActorNotFoundError } from '../domain/errors';
import { CreateNotificationsUseCase } from './create-notifications.use-case';
import {
    PASSWORD_RESET_REQUESTED_SUBSCRIBER,
    PasswordResetRequestedSubscriber,
} from './password-reset-requested.subscriber';
import {
    FakeUserDirectory,
    FixedClock,
    InMemoryNotificationRepository,
    RecordingCreationMetrics,
    RecordingEventPublisher,
    SnapshotTransactionRunner,
} from './test-doubles';

const EVENT_ID = '0c8d7e6f-5a4b-4c3d-9e2f-1a0b9c8d7e6f';
const metadata = { timestamp: 1_700_000_000_000, correlationId: 'corr-1', userId: 'u' };

const requested = (userId: string): PasswordResetRequestedEvent =>
    new PasswordResetRequestedEvent({
        id: EVENT_ID,
        aggregateId: 'req-1',
        requestId: 'req-1',
        userId,
        requestedAt: '2026-03-01T12:00:00.000Z',
        metadata,
    });

describe('PasswordResetRequestedSubscriber', () => {
    let notifications: InMemoryNotificationRepository;
    let users: FakeUserDirectory;
    let subscriber: PasswordResetRequestedSubscriber;

    beforeEach(() => {
        notifications = new InMemoryNotificationRepository();
        users = new FakeUserDirectory();
        users.fullNameById.set('anna-id', 'Анна Иванова');
        users.loginById.set('anna-id', 'anna');
        users.adminIds = ['admin-1', 'admin-2'];
        const transactions = new SnapshotTransactionRunner([notifications]);
        const create = new CreateNotificationsUseCase(
            notifications,
            new FixedClock(),
            transactions,
            new RecordingEventPublisher(transactions),
            new RecordingCreationMetrics(),
        );
        subscriber = new PasswordResetRequestedSubscriber(users, create);
    });

    it('has a stable name', () => {
        expect(subscriber.name).toBe(PASSWORD_RESET_REQUESTED_SUBSCRIBER);
        expect(PASSWORD_RESET_REQUESTED_SUBSCRIBER).toBe('notifications.password-reset-requested');
    });

    it('notifies every administrator once', async () => {
        await subscriber.handle(requested('anna-id'));

        const stored = [...notifications.byId.values()];
        expect(stored.map((n) => n.recipientId).sort()).toEqual(['admin-1', 'admin-2']);
        expect(stored[0].type).toBe('password-reset.requested');
        expect(stored[0].content.body).toContain('Анна Иванова (anna)');
        expect(stored[0].sourceEventId).toBe(EVENT_ID);
    });

    it('does not duplicate on reprocessing', async () => {
        await subscriber.handle(requested('anna-id'));
        await subscriber.handle(requested('anna-id'));

        expect(notifications.byId.size).toBe(2);
    });

    it('does not notify a dismissed administrator absent from the active list', async () => {
        users.adminIds = ['admin-1'];

        await subscriber.handle(requested('anna-id'));

        expect([...notifications.byId.values()].map((n) => n.recipientId)).toEqual(['admin-1']);
    });

    it('is a success without notifications when the employee is the only administrator', async () => {
        users.adminIds = ['anna-id'];

        await expect(subscriber.handle(requested('anna-id'))).resolves.toBeUndefined();

        expect(notifications.byId.size).toBe(0);
    });

    it('fails for an unknown employee', async () => {
        await expect(subscriber.handle(requested('ghost-id'))).rejects.toBeInstanceOf(
            NotificationActorNotFoundError,
        );
    });
});
