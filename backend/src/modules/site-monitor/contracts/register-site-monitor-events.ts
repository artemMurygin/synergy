import type { DomainEventRegistry } from '../../../shared/outbox/application/domain-event-registry';
import {
    RUN_PUBLISHED_EVENT_TYPE,
    SiteMonitorRunPublishedEvent,
    runPublishedPayloadSchema,
    type RunPublishedPayload,
} from './run-published.event';

export function registerSiteMonitorEvents(registry: DomainEventRegistry): void {
    registry.registerEvent({
        eventType: RUN_PUBLISHED_EVENT_TYPE,
        eventClass: SiteMonitorRunPublishedEvent,
        schema: runPublishedPayloadSchema,
        toPayload: (event): RunPublishedPayload => ({
            runId: event.runId,
            date: event.date,
            firstPublication: event.firstPublication,
        }),
        fromRecord: ({ id, aggregateId, metadata, payload }) =>
            new SiteMonitorRunPublishedEvent({ id, aggregateId, metadata, ...payload }),
    });
}
