export interface ManagerRef {
    id: string;
    fullName: string;
}

/** A role assigned to the employee: the explicit assignments only, the implicit `employee` role is not listed. */
export interface RoleRef {
    id: string;
    name: string;
}

export interface DepartmentRef {
    id: string;
    name: string;
}

/** Read model of an employee for the admin directory: user, profile, department and roles joined. */
export interface EmployeeView {
    id: string;
    login: string;
    isActive: boolean;
    mustChangePassword: boolean;
    fullName: string;
    lastName: string | null;
    firstName: string | null;
    middleName: string | null;
    position: string | null;
    email: string | null;
    scrmEmployeeId: string | null;
    department: DepartmentRef | null;
    roles: RoleRef[];
    /** Id of the direct manager, null without one; `manager` carries the same id with the full name. */
    managerId: string | null;
    manager: ManagerRef | null;
}

export interface EmployeeListFilter {
    search?: string;
    departmentId?: string;
    isActive?: boolean;
    limit: number;
    page: number;
}
