import { z } from 'zod';
import { DomainEvent, type DomainEventProps } from '../../../shared/ddd';

export const PASSWORD_RESET_REQUESTED_EVENT_TYPE = 'auth.password_reset_requested';

export const passwordResetRequestedPayloadSchema = z.object({
    requestId: z.string().min(1),
    userId: z.string().min(1),
    requestedAt: z.string().min(1),
});

export type PasswordResetRequestedPayload = z.infer<typeof passwordResetRequestedPayloadSchema>;

/** Employee asked to reset the password; the aggregate id is the request id. */
export class PasswordResetRequestedEvent extends DomainEvent {
    readonly requestId: string;

    readonly userId: string;

    /** ISO timestamp. */
    readonly requestedAt: string;

    constructor(props: DomainEventProps<PasswordResetRequestedPayload>) {
        super(props);
        this.requestId = props.requestId;
        this.userId = props.userId;
        this.requestedAt = props.requestedAt;
    }
}
