import { describe, expect, it } from 'vitest';
import {
    DomainEventRegistry,
    InvalidEventPayloadError,
} from '../../../shared/outbox/application/domain-event-registry';
import {
    PASSWORD_RESET_REQUESTED_EVENT_TYPE,
    PasswordResetRequestedEvent,
} from './password-reset-requested.event';
import { registerAuthEvents } from './register-auth-events';

const metadata = { timestamp: 1_700_000_000_000, correlationId: 'corr-1', userId: 'u' };
const REQUEST_ID = '5b0e6c1e-7d1f-4f43-9a3e-2b1c0d9e8f7a';
const USER_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

function registry(): DomainEventRegistry {
    const events = new DomainEventRegistry();
    registerAuthEvents(events);
    return events;
}

describe('PasswordResetRequested contract', () => {
    it('has a stable type', () => {
        expect(PASSWORD_RESET_REQUESTED_EVENT_TYPE).toBe('auth.password_reset_requested');
    });

    it('serializes the payload and restores an equal event', () => {
        const events = registry();
        const original = new PasswordResetRequestedEvent({
            aggregateId: REQUEST_ID,
            requestId: REQUEST_ID,
            userId: USER_ID,
            requestedAt: '2026-01-01T00:00:00.000Z',
            metadata,
        });
        const serialized = events.serialize(original);
        expect(serialized.eventType).toBe(PASSWORD_RESET_REQUESTED_EVENT_TYPE);
        expect(serialized.payload).toEqual({
            requestId: REQUEST_ID,
            userId: USER_ID,
            requestedAt: '2026-01-01T00:00:00.000Z',
        });
        const restored = events.restore({
            id: original.id,
            eventType: serialized.eventType,
            aggregateId: original.aggregateId,
            payload: JSON.parse(JSON.stringify(serialized.payload)),
            metadata: JSON.parse(JSON.stringify(original.metadata)),
        });
        expect(restored).toBeInstanceOf(PasswordResetRequestedEvent);
        if (!(restored instanceof PasswordResetRequestedEvent)) return;
        expect(restored.id).toBe(original.id);
        expect(restored.aggregateId).toBe(REQUEST_ID);
        expect(restored.requestId).toBe(REQUEST_ID);
        expect(restored.userId).toBe(USER_ID);
        expect(restored.requestedAt).toBe('2026-01-01T00:00:00.000Z');
        expect(restored.metadata).toEqual(metadata);
    });

    it('rejects a payload without requestId', () => {
        expect(() =>
            registry().restore({
                id: 'e1',
                eventType: PASSWORD_RESET_REQUESTED_EVENT_TYPE,
                aggregateId: REQUEST_ID,
                payload: { userId: USER_ID, requestedAt: '2026-01-01T00:00:00.000Z' },
                metadata,
            }),
        ).toThrow(InvalidEventPayloadError);
    });
});
