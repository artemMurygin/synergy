import type { DomainEventRegistry } from '../../../shared/outbox/application/domain-event-registry';
import {
    PASSWORD_RESET_REQUESTED_EVENT_TYPE,
    PasswordResetRequestedEvent,
    passwordResetRequestedPayloadSchema,
    type PasswordResetRequestedPayload,
} from './password-reset-requested.event';

import {
    ROLE_CHANGED_EVENT_TYPE,
    RoleChangedEvent,
    roleChangedPayloadSchema,
    type RoleChangedPayload,
} from './role-changed.event';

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
    registry.registerEvent({
        eventType: ROLE_CHANGED_EVENT_TYPE,
        eventClass: RoleChangedEvent,
        schema: roleChangedPayloadSchema,
        toPayload: (event): RoleChangedPayload => ({
            roleId: event.roleId,
            change: event.change,
            actorId: event.actorId,
            changedAt: event.changedAt,
        }),
        fromRecord: ({ id, aggregateId, metadata, payload }) =>
            new RoleChangedEvent({ id, aggregateId, metadata, ...payload }),
    });
}
