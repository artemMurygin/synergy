import { Injectable, Logger } from '@nestjs/common';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { RoleChangedEvent, type RoleChange } from '../contracts/role-changed.event';

/** Audit trail of role changes: an outbox event (in the caller's transaction) and a structured log without personal data. */
@Injectable()
export class RoleAudit {
    private readonly logger = new Logger(RoleAudit.name);

    constructor(private readonly events: DomainEventPublisherPort) {}

    async record(change: RoleChange, roleId: string, actorId: string, at: Date): Promise<void> {
        const changedAt = at.toISOString();
        await this.events.publish([
            new RoleChangedEvent({
                aggregateId: roleId,
                roleId,
                change,
                actorId,
                changedAt,
                metadata: { userId: actorId },
            }),
        ]);
        this.logger.log({ event: 'role_changed', change, roleId, actorId, changedAt });
    }
}
