export interface DirectoryUser {
    id: string;
    login: string;
    /** Full name of the employee, or the login when the profile has no name. */
    fullName: string;
}

export abstract class UserDirectory {
    abstract findByIds(ids: readonly string[]): Promise<DirectoryUser[]>;

    /** Returns only existing active users among the given ids. */
    abstract findActiveByIds(ids: readonly string[]): Promise<DirectoryUser[]>;

    /**
     * Active users whose login or full name contains every word of the query, in any order
     * (case-insensitive, «ё» equals «е»), at most `limit`.
     * A blank query finds nobody.
     */
    abstract searchActive(query: string, limit: number): Promise<DirectoryUser[]>;
}
