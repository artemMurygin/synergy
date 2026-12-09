import { sheetUrl } from '../domain/format-screening-summary';
import { ScreeningNotFoundError } from '../domain/errors';
import { type ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { type Screening } from '../domain/screening';
import { type ScreeningCountersInput } from '../domain/screening-counters';
import { type ScreeningOutcome } from '../domain/screening-outcome';
import { type ScreeningStatus } from '../domain/screening-status';

export interface ScreeningView {
    number: number;
    title: string;
    status: ScreeningStatus;
    outcome: ScreeningOutcome | null;
    counters: ScreeningCountersInput;
    target: number;
    maxViewed: number;
    sheetUrl: string;
}

export function toScreeningView(screening: Screening): ScreeningView {
    const { viewed, evaluated, matched, written } = screening.counters;
    return {
        number: screening.number,
        title: screening.plan.title,
        status: screening.status,
        outcome: screening.outcome,
        counters: { viewed, evaluated, matched, written },
        target: screening.plan.target,
        maxViewed: screening.plan.maxViewed,
        sheetUrl: sheetUrl(screening),
    };
}

/** Своя задача по номеру или последняя; чужая и отсутствующая одинаково дают ScreeningNotFoundError. */
export async function findOwnedScreening(
    screenings: ScreeningRepositoryPort,
    userId: string,
    number?: number,
): Promise<Screening> {
    const screening =
        number === undefined
            ? await screenings.findLatestOwned(userId)
            : await screenings.findOwnedByNumber(number, userId);
    if (!screening) throw new ScreeningNotFoundError(number ?? null);
    return screening;
}
