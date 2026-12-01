export interface OrgDepartmentRef {
    id: string;
    name: string;
}

export interface OrgDepartmentVariant {
    departmentId: string;
    name: string;
    departmentIds: string[];
    departmentNames: string[];
}

export interface OrgPosition {
    department: OrgDepartmentRef | null;
    manager: { id: string; fullName: string } | null;
    isHead: boolean;
    myDepartments: OrgDepartmentVariant[];
    subordinateCount: number;
}

export interface OrgEmployee {
    id: string;
    fullName: string;
    login: string;
    position: string | null;
    department: OrgDepartmentRef | null;
}

export interface OrgEmployeesQuery {
    scope: 'subordinates' | 'department';
    departmentId?: string;
    query?: string;
    limit: number;
    page: number;
}

export interface OrgEmployeesPage {
    employees: OrgEmployee[];
    total: number;
    hasMore: boolean;
}

/** Organization structure as the assistant sees it: for one user, without contacts. */
export abstract class OrgStructurePort {
    abstract position(userId: string): Promise<OrgPosition>;
    /**
     * Throws OrgDepartmentNotFoundError (unknown or not available), OrgDepartmentChoiceRequiredError
     * (no department given and several variants) or OrgEmployeeNotFoundError.
     */
    abstract employees(userId: string, query: OrgEmployeesQuery): Promise<OrgEmployeesPage>;
}
