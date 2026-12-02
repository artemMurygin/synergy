export interface OrgDepartmentRef {
    id: string;
    name: string;
}

/** Node of the department tree read for one user: `isHeaded` marks the departments he heads. */
export interface OrgDepartmentNode {
    id: string;
    name: string;
    parentId: string | null;
    isHeaded: boolean;
}

/** Employee for the assistant: no email and no other contacts. */
export interface OrgEmployeeView {
    id: string;
    fullName: string;
    login: string;
    position: string | null;
    department: OrgDepartmentRef | null;
}

export interface OrgEmployeesPage {
    employees: OrgEmployeeView[];
    total: number;
    hasMore: boolean;
}

export interface MyDepartmentOption {
    departmentId: string;
    name: string;
    departmentIds: string[];
    departmentNames: string[];
}

export interface OrgPositionView {
    department: OrgDepartmentRef | null;
    manager: { id: string; fullName: string } | null;
    isHead: boolean;
    myDepartments: MyDepartmentOption[];
    subordinateCount: number;
}
