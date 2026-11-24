import type { Email } from '../email';
import type { EmployeeProfile } from '../employee-profile';

export abstract class UserProfileRepository {
    /** Null when the user has no profile row (an empty profile). */
    abstract findByUserId(userId: string): Promise<EmployeeProfile | null>;
    /** Inserts or updates by user id. */
    abstract save(profile: EmployeeProfile): Promise<void>;
    /**
     * Sets or clears (null) the direct manager, creating an empty profile row when there is none.
     * `save` leaves the manager untouched, so a stale profile copy cannot overwrite it.
     */
    abstract setManager(userId: string, managerId: string | null): Promise<void>;
    /** Clears the manager of every direct subordinate of managerId. */
    abstract clearManagerOfSubordinates(managerId: string): Promise<void>;
    /** Case-insensitive; the profile of exceptUserId is ignored. */
    abstract isEmailTaken(email: Email, exceptUserId?: string): Promise<boolean>;
}
