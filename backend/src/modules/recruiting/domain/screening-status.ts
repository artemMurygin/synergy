export const SCREENING_STATUSES = [
    'queued',
    'running',
    'completed',
    'failed',
    'cancelled',
] as const;

export type ScreeningStatus = (typeof SCREENING_STATUSES)[number];

export function isFinalStatus(status: ScreeningStatus): boolean {
    return status === 'completed' || status === 'failed' || status === 'cancelled';
}
