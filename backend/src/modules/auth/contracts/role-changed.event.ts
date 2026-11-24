import { z } from 'zod';
import { DomainEvent, type DomainEventProps } from '../../../shared/ddd';

export const ROLE_CHANGED_EVENT_TYPE = 'auth.role_changed';

export const ROLE_CHANGES = ['created', 'updated', 'deleted', 'assigned'] as const;

export type RoleChange = (typeof ROLE_CHANGES)[number];

export const roleChangedPayloadSchema = z.object({
    roleId: z.string().min(1),
    change: z.enum(ROLE_CHANGES),
    actorId: z.string().min(1),
    changedAt: z.string().min(1),
});

export type RoleChangedPayload = z.infer<typeof roleChangedPayloadSchema>;

/** Audit event: a role was created, changed, deleted or (re)assigned. Identifiers and time only, no personal data. */
export class RoleChangedEvent extends DomainEvent {
    readonly roleId: string;

    readonly change: RoleChange;

    readonly actorId: string;

    /** ISO timestamp. */
    readonly changedAt: string;

    constructor(props: DomainEventProps<RoleChangedPayload>) {
        super(props);
        this.roleId = props.roleId;
        this.change = props.change;
        this.actorId = props.actorId;
        this.changedAt = props.changedAt;
    }
}
