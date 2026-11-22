import { BaseError, INTERNAL_ERROR } from '../../../shared/errors';

export const PASSWORD_RESET_REQUEST_STATUSES = [
    'open',
    'completed',
    'rejected',
    'cancelled',
] as const;

export type PasswordResetRequestStatus = (typeof PASSWORD_RESET_REQUEST_STATUSES)[number];

export class InvalidPasswordResetRequestStatusError extends BaseError {
    readonly code = INTERNAL_ERROR;
}

function isPasswordResetRequestStatus(raw: unknown): raw is PasswordResetRequestStatus {
    return PASSWORD_RESET_REQUEST_STATUSES.some((status) => status === raw);
}

export const PasswordResetRequestStatus = {
    /** Closed set: an unknown database value is rejected. */
    of(raw: unknown): PasswordResetRequestStatus {
        if (isPasswordResetRequestStatus(raw)) return raw;
        throw new InvalidPasswordResetRequestStatusError(
            `Unknown password reset request status: ${String(raw)}`,
        );
    },
};
