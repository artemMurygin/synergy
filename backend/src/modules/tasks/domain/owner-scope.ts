/** Resolved scope of task owners: all users, or a set of user ids (empty = no access). */
export class OwnerScope {
    private constructor(
        readonly isAll: boolean,
        readonly userIds: ReadonlySet<string>,
    ) {
        Object.freeze(this);
    }

    static all(): OwnerScope {
        return new OwnerScope(true, new Set());
    }

    static none(): OwnerScope {
        return new OwnerScope(false, new Set());
    }

    static of(userIds: Iterable<string>): OwnerScope {
        return new OwnerScope(false, new Set(userIds));
    }

    get isEmpty(): boolean {
        return !this.isAll && this.userIds.size === 0;
    }

    /** True when any of the object's owners is covered by the scope. */
    includes(ownerIds: readonly string[]): boolean {
        if (this.isAll) return true;
        return ownerIds.some((id) => this.userIds.has(id));
    }
}
