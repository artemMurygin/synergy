import { PasswordResetRequestClosedError } from './errors';
import type { PasswordResetComment } from './password-reset-comment';
import type { PasswordResetRequestStatus } from './password-reset-request-status';

export interface PasswordResetRequestProps {
    id: string;
    userId: string;
    status: PasswordResetRequestStatus;
    comment: PasswordResetComment | null;
    createdAt: Date;
    lastRequestedAt: Date;
    closedAt: Date | null;
    closedBy: string | null;
}

/** Employee's request to reset the password; at most one open request per employee. */
export class PasswordResetRequest {
    private constructor(private props: PasswordResetRequestProps) {}

    static open(input: {
        id: string;
        userId: string;
        comment: PasswordResetComment | null;
        now: Date;
    }): PasswordResetRequest {
        return new PasswordResetRequest({
            id: input.id,
            userId: input.userId,
            status: 'open',
            comment: input.comment,
            createdAt: input.now,
            lastRequestedAt: input.now,
            closedAt: null,
            closedBy: null,
        });
    }

    static restore(props: PasswordResetRequestProps): PasswordResetRequest {
        return new PasswordResetRequest({ ...props });
    }

    get id(): string {
        return this.props.id;
    }
    get userId(): string {
        return this.props.userId;
    }
    get status(): PasswordResetRequestStatus {
        return this.props.status;
    }
    get comment(): PasswordResetComment | null {
        return this.props.comment;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get lastRequestedAt(): Date {
        return this.props.lastRequestedAt;
    }
    get closedAt(): Date | null {
        return this.props.closedAt;
    }
    get closedBy(): string | null {
        return this.props.closedBy;
    }

    /** Repeated request: the comment is replaced only by a non-empty one. */
    touch(comment: PasswordResetComment | null, now: Date): void {
        this.assertOpen();
        this.props.lastRequestedAt = now;
        if (comment !== null) this.props.comment = comment;
    }

    complete(adminId: string, now: Date): void {
        this.close('completed', adminId, now);
    }

    reject(adminId: string, now: Date): void {
        this.close('rejected', adminId, now);
    }

    cancel(now: Date): void {
        this.close('cancelled', null, now);
    }

    private close(status: PasswordResetRequestStatus, adminId: string | null, now: Date): void {
        this.assertOpen();
        this.props.status = status;
        this.props.closedAt = now;
        this.props.closedBy = adminId;
    }

    private assertOpen(): void {
        if (this.props.status !== 'open') throw new PasswordResetRequestClosedError();
    }
}
