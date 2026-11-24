import type { AccessRole } from '../access/access-role';

export interface RoleWithAssignments {
    role: AccessRole;
    /** Number of users the role is assigned to. */
    assignmentCount: number;
}

export abstract class RoleQuery {
    /** All roles with grants and assignment counts, ordered by name. */
    abstract list(): Promise<RoleWithAssignments[]>;
    abstract countAssignments(roleId: string): Promise<number>;
    /** Roles explicitly assigned to the user (the implicit `employee` is not included), with grants. */
    abstract findForUser(userId: string): Promise<AccessRole[]>;
}
