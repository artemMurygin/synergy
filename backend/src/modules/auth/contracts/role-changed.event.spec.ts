import { describe, expect, it } from 'vitest';
import {
    DomainEventRegistry,
    InvalidEventPayloadError,
} from '../../../shared/outbox/application/domain-event-registry';
import { ROLE_CHANGED_EVENT_TYPE, RoleChangedEvent } from './role-changed.event';
import { registerAuthEvents } from './register-auth-events';

const metadata = { timestamp: 1_700_000_000_000, correlationId: 'corr-1', userId: 'u' };
const ROLE_ID = '5b0e6c1e-7d1f-4f43-9a3e-2b1c0d9e8f7a';
const ACTOR_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

function registry(): DomainEventRegistry {
    const events = new DomainEventRegistry();
    registerAuthEvents(events);
    return events;
}

describe('RoleChanged contract', () => {
    it('has a stable type', () => {
        expect(ROLE_CHANGED_EVENT_TYPE).toBe('auth.role_changed');
    });

    it.each(['created', 'updated', 'deleted', 'assigned'] as const)(
        'serializes %s with ids, actor and time only and restores an equal event',
        (change) => {
            const events = registry();
            const original = new RoleChangedEvent({
                aggregateId: ROLE_ID,
                roleId: ROLE_ID,
                change,
                actorId: ACTOR_ID,
                changedAt: '2026-01-01T00:00:00.000Z',
                metadata,
            });
            const serialized = events.serialize(original);
            expect(serialized.eventType).toBe(ROLE_CHANGED_EVENT_TYPE);
            expect(serialized.payload).toEqual({
                roleId: ROLE_ID,
                change,
                actorId: ACTOR_ID,
                changedAt: '2026-01-01T00:00:00.000Z',
            });
            const restored = events.restore({
                id: original.id,
                eventType: serialized.eventType,
                aggregateId: original.aggregateId,
                payload: JSON.parse(JSON.stringify(serialized.payload)),
                metadata: JSON.parse(JSON.stringify(original.metadata)),
            });
            expect(restored).toBeInstanceOf(RoleChangedEvent);
            if (!(restored instanceof RoleChangedEvent)) return;
            expect(restored.roleId).toBe(ROLE_ID);
            expect(restored.change).toBe(change);
            expect(restored.actorId).toBe(ACTOR_ID);
            expect(restored.changedAt).toBe('2026-01-01T00:00:00.000Z');
            expect(restored.metadata).toEqual(metadata);
        },
    );

    it('rejects an unknown change kind and a missing actor', () => {
        const base = { roleId: ROLE_ID, change: 'created', actorId: ACTOR_ID, changedAt: 't' };
        for (const payload of [
            { ...base, change: 'renamed' },
            { ...base, actorId: undefined },
        ]) {
            expect(() =>
                registry().restore({
                    id: 'e1',
                    eventType: ROLE_CHANGED_EVENT_TYPE,
                    aggregateId: ROLE_ID,
                    payload,
                    metadata,
                }),
            ).toThrow(InvalidEventPayloadError);
        }
    });
});
