import type { PasswordResetRequestView } from '../password-reset-request-view';

export abstract class PasswordResetRequestQueryPort {
    /** Open requests from the oldest to the newest, with the total of the filter. */
    abstract listOpen(filter: {
        limit: number;
        offset: number;
        employeeId?: string;
    }): Promise<{ items: PasswordResetRequestView[]; total: number }>;
    /** The request of any status. */
    abstract findById(id: string): Promise<PasswordResetRequestView | null>;
}
