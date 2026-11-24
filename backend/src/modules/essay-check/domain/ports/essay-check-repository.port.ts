import type { EssayCheck } from '../essay-check';

export interface EssayCheckRepository {
    save(check: EssayCheck): Promise<void>;
    findById(id: string): Promise<EssayCheck | null>;
    update(check: EssayCheck): Promise<void>;
    /** Deletes checks with expiresAt <= now; returns the number deleted. */
    deleteExpired(now: Date): Promise<number>;
    /** Marks queued/processing checks older than staleMinutes as failed; returns the number changed. */
    failStale(now: Date, staleMinutes: number): Promise<number>;
}
