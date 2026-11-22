export const PASSWORD_RESET_REQUEST_STATUSES = [
    'open',
    'completed',
    'rejected',
    'cancelled',
] as const;

export type PasswordResetRequestStatus = (typeof PASSWORD_RESET_REQUEST_STATUSES)[number];

export class InvalidPasswordResetRequestStatusError extends Error {}

export const PasswordResetRequestStatus = {
    /** Closed set: an unknown database value is rejected. */
    of(raw: unknown): PasswordResetRequestStatus {
        if (
            typeof raw === 'string' &&
            (PASSWORD_RESET_REQUEST_STATUSES as readonly string[]).includes(raw)
        ) {
            return raw as PasswordResetRequestStatus;
        }
        throw new InvalidPasswordResetRequestStatusError(
            `Unknown password reset request status: ${String(raw)}`,
        );
    },
};
