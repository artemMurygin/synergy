import { describe, expect, it } from 'vitest';
import {
    DomainEventRegistry,
    InvalidEventPayloadError,
} from '../../../shared/outbox/application/domain-event-registry';
import { RUN_PUBLISHED_EVENT_TYPE, SiteMonitorRunPublishedEvent } from './run-published.event';
import { registerSiteMonitorEvents } from './register-site-monitor-events';

const RUN_ID = '5b0e6c1e-7d1f-4f43-9a3e-2b1c0d9e8f7a';
const metadata = { timestamp: 1_700_000_000_000 };

function registry(): DomainEventRegistry {
    const events = new DomainEventRegistry();
    registerSiteMonitorEvents(events);
    return events;
}

function published(firstPublication = true): SiteMonitorRunPublishedEvent {
    return new SiteMonitorRunPublishedEvent({
        aggregateId: RUN_ID,
        runId: RUN_ID,
        date: '2026-11-26',
        firstPublication,
        metadata,
    });
}

describe('site_monitor.run_published registration', () => {
    it('serializes runId, date and firstPublication', () => {
        const serialized = registry().serialize(published());

        expect(serialized.eventType).toBe(RUN_PUBLISHED_EVENT_TYPE);
        expect(RUN_PUBLISHED_EVENT_TYPE).toBe('site_monitor.run_published');
        expect(serialized.payload).toEqual({
            runId: RUN_ID,
            date: '2026-11-26',
            firstPublication: true,
        });
    });

    it('restores an equal event', () => {
        const events = registry();
        const original = published(false);
        const serialized = events.serialize(original);

        const restored = events.restore({
            id: original.id,
            eventType: serialized.eventType,
            aggregateId: original.aggregateId,
            payload: JSON.parse(JSON.stringify(serialized.payload)),
            metadata: JSON.parse(JSON.stringify(original.metadata)),
        });

        expect(restored).toBeInstanceOf(SiteMonitorRunPublishedEvent);
        if (!(restored instanceof SiteMonitorRunPublishedEvent)) return;
        expect(restored.id).toBe(original.id);
        expect(restored.runId).toBe(RUN_ID);
        expect(restored.date).toBe('2026-11-26');
        expect(restored.firstPublication).toBe(false);
    });

    it.each([
        ['a bad date', { runId: RUN_ID, date: '26.11.2026', firstPublication: true }],
        ['a missing flag', { runId: RUN_ID, date: '2026-11-26' }],
        ['a missing run id', { date: '2026-11-26', firstPublication: true }],
    ])('rejects a payload with %s', (_case, payload) => {
        expect(() =>
            registry().restore({
                id: 'e1',
                eventType: RUN_PUBLISHED_EVENT_TYPE,
                aggregateId: RUN_ID,
                payload,
                metadata,
            }),
        ).toThrow(InvalidEventPayloadError);
    });
});
