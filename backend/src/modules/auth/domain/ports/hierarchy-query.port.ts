// Shared by the walk down (subordinates) and the walk up (manager), so the manager always sees the employee among the subordinates.
export const MAX_HIERARCHY_DEPTH = 20;

export abstract class HierarchyQuery {
    /**
     * Subordinates: all profiles of the subtrees of the departments the user heads, without the
     * user himself, dismissed ones too. Depth is capped by maxDepth and the result by 5000 ids; cycles in the data are safe.
     */
    abstract subordinatesOf(userId: string, maxDepth: number): Promise<string[]>;
    /** Active members of the user's department, without the user himself; empty without a department. */
    abstract departmentMembers(userId: string): Promise<string[]>;
}
