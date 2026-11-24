export abstract class HierarchyQuery {
    /**
     * Transitive subordinates (direct ones included), without the user himself, dismissed ones
     * too. Depth is capped by maxDepth and the result by 5000 ids; cycles in the data are safe.
     */
    abstract subordinatesOf(userId: string, maxDepth: number): Promise<string[]>;
    /** Active members of the user's department, without the user himself; empty without a department. */
    abstract departmentMembers(userId: string): Promise<string[]>;
    /** Managers from the direct one to the top, without the user himself; cycles in the data are safe. */
    abstract managerChain(userId: string): Promise<string[]>;
}
