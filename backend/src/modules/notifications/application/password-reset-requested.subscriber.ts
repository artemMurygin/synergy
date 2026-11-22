import { Injectable } from '@nestjs/common';
import type { DomainEvent } from '../../../shared/ddd';
import type { EventSubscriber } from '../../../shared/outbox/application/domain-event-registry';
import { PasswordResetRequestedEvent } from '../../auth/contracts/password-reset-requested.event';
import { NotificationActorNotFoundError } from '../domain/errors';
import { PasswordResetRequestedRule } from '../domain/password-reset-requested.rule';
import { UserDirectoryPort } from '../domain/ports/user-directory.port';
import { CreateNotificationsUseCase } from './create-notifications.use-case';
import { UnexpectedSourceEventError } from './task-created.subscriber';

export const PASSWORD_RESET_REQUESTED_SUBSCRIBER = 'notifications.password-reset-requested';

/** On a password reset request: `password-reset.requested` for every active admin except the employee. */
@Injectable()
export class PasswordResetRequestedSubscriber implements EventSubscriber {
    readonly name = PASSWORD_RESET_REQUESTED_SUBSCRIBER;

    private readonly rule = new PasswordResetRequestedRule();

    constructor(
        private readonly users: UserDirectoryPort,
        private readonly createNotifications: CreateNotificationsUseCase,
    ) {}

    async handle(event: DomainEvent): Promise<void> {
        if (!(event instanceof PasswordResetRequestedEvent)) {
            throw new UnexpectedSourceEventError(
                'Subscriber expects PasswordResetRequestedEvent',
                undefined,
                { subscriber: this.name, eventClass: event.constructor.name },
            );
        }
        const [fullName, login, adminIds] = await Promise.all([
            this.users.findFullNameById(event.userId),
            this.users.findLoginById(event.userId),
            this.users.listActiveAdminIds(),
        ]);
        if (fullName === null || login === null) {
            throw new NotificationActorNotFoundError(event.userId);
        }
        const drafts = this.rule.apply(event, { fullName, login }, adminIds);
        if (drafts.length === 0) return;
        await this.createNotifications.execute(event.id, drafts);
    }
}
