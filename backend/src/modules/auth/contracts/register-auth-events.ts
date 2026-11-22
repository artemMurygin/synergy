import type { DomainEventRegistry } from '../../../shared/outbox/application/domain-event-registry';
import {
    PASSWORD_RESET_REQUESTED_EVENT_TYPE,
    PasswordResetRequestedEvent,
    passwordResetRequestedPayloadSchema,
    type PasswordResetRequestedPayload,
} from './password-reset-requested.event';

export function registerAuthEvents(registry: DomainEventRegistry): void {
    registry.registerEvent({
        eventType: PASSWORD_RESET_REQUESTED_EVENT_TYPE,
        eventClass: PasswordResetRequestedEvent,
        schema: passwordResetRequestedPayloadSchema,
        toPayload: (event): PasswordResetRequestedPayload => ({
            requestId: event.requestId,
            userId: event.userId,
            requestedAt: event.requestedAt,
        }),
        fromRecord: ({ id, aggregateId, metadata, payload }) =>
            new PasswordResetRequestedEvent({ id, aggregateId, metadata, ...payload }),
    });
}
