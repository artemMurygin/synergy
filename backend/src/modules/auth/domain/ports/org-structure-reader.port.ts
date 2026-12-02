import type { OrgDepartmentNode, OrgEmployeeView } from '../org/org-structure-view';

export interface ListActiveEmployeesQuery {
    departmentIds: string[];
    excludedUserId?: string;
    /** Words of the name or login, in any order. */
    query?: string;
    limit: number;
    offset: number;
}

export interface ActiveMembers {
    memberIds: string[];
    unknownDepartmentIds: string[];
}

export abstract class OrgStructureReaderPort {
    /** Departments the user heads and everything nested in them; empty when he heads none. */
    abstract findHeadedSubtrees(userId: string): Promise<OrgDepartmentNode[]>;
    /** Active employees of exactly the given departments, newest data, no email. */
    abstract listActiveEmployees(
        query: ListActiveEmployeesQuery,
    ): Promise<{ employees: OrgEmployeeView[]; total: number }>;
    /** Active members of exactly the given departments (nested ones are not added). */
    abstract findActiveMemberIds(departmentIds: string[]): Promise<ActiveMembers>;
}
