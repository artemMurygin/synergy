import { z } from 'zod';
import { DomainEvent, type DomainEventProps } from '../../../shared/ddd';

export const RUN_PUBLISHED_EVENT_TYPE = 'site_monitor.run_published';

export const runPublishedPayloadSchema = z.object({
    runId: z.string().min(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    firstPublication: z.boolean(),
});

export type RunPublishedPayload = z.infer<typeof runPublishedPayloadSchema>;

/** Прогон дня опубликован; `firstPublication` — для даты это первая публикация. */
export class SiteMonitorRunPublishedEvent extends DomainEvent {
    readonly runId: string;

    /** YYYY-MM-DD. */
    readonly date: string;

    readonly firstPublication: boolean;

    constructor(props: DomainEventProps<RunPublishedPayload>) {
        super(props);
        this.runId = props.runId;
        this.date = props.date;
        this.firstPublication = props.firstPublication;
    }
}
