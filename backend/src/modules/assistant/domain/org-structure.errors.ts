/** The department does not exist or the user may not see it: one answer for both. */
export class OrgDepartmentNotFoundError extends Error {
    constructor() {
        super('Department not found');
    }
}

/** Several "my department" variants and none was named. */
export class OrgDepartmentChoiceRequiredError extends Error {
    constructor(readonly departmentNames: readonly string[]) {
        super(`Several departments are available: ${departmentNames.join(', ')}`);
    }
}

/** The user of the run is not found among the employees. */
export class OrgEmployeeNotFoundError extends Error {
    constructor() {
        super('Employee not found');
    }
}
