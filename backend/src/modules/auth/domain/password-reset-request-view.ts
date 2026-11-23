import type { DepartmentRef } from './employee-view';
import type { PasswordResetRequestStatus } from './password-reset-request-status';

/** Read model of a password reset request with the employee joined. */
export interface PasswordResetRequestView {
    id: string;
    status: PasswordResetRequestStatus;
    employee: {
        id: string;
        login: string;
        fullName: string;
        department: DepartmentRef | null;
    };
    comment: string | null;
    createdAt: Date;
    lastRequestedAt: Date;
    closedAt: Date | null;
}
