export interface ResolvedDepartmentMembers {
    /** Active employees of exactly the requested departments. */
    memberIds: string[];
    /** Requested ids that are unknown or not available to the caller. */
    unknownDepartmentIds: string[];
}

export abstract class DepartmentMembersPort {
    abstract resolve(departmentIds: readonly string[]): Promise<ResolvedDepartmentMembers>;
}
