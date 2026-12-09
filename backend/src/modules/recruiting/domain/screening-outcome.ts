export const COMPLETED_REASONS = ['target_reached', 'limit_reached', 'exhausted'] as const;
export const FAILED_CODES = [
    'hh_auth_lost',
    'hh_daily_limit',
    'sheet_access_lost',
    'internal',
] as const;

export type CompletedReason = (typeof COMPLETED_REASONS)[number];
export type FailedCode = (typeof FAILED_CODES)[number];

export type ScreeningOutcome =
    | { readonly kind: 'completed'; readonly reason: CompletedReason }
    | { readonly kind: 'failed'; readonly code: FailedCode }
    | { readonly kind: 'cancelled' };

export const ScreeningOutcome = {
    completed(reason: CompletedReason): ScreeningOutcome {
        return { kind: 'completed', reason };
    },
    failed(code: FailedCode): ScreeningOutcome {
        return { kind: 'failed', code };
    },
    cancelled(): ScreeningOutcome {
        return { kind: 'cancelled' };
    },
};
