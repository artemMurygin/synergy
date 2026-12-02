import { Injectable } from '@nestjs/common';
import { EmployeeNotFoundError } from '../domain/errors';
import { MyDepartmentOptions } from '../domain/org/my-department-options';
import type { OrgPositionView } from '../domain/org/org-structure-view';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { OrgStructureReaderPort } from '../domain/ports/org-structure-reader.port';

/** Where the user sits in the organization: department, manager, "my department" variants, subordinates. */
@Injectable()
export class GetOrgPositionUseCase {
    constructor(
        private readonly employees: EmployeeQuery,
        private readonly reader: OrgStructureReaderPort,
    ) {}

    async execute(userId: string): Promise<OrgPositionView> {
        const employee = await this.employees.findById(userId);
        if (employee === null) throw new EmployeeNotFoundError();
        const nodes = await this.reader.findHeadedSubtrees(userId);
        const mine = MyDepartmentOptions.of(nodes, employee.department);
        const departmentIds = mine.isHead
            ? [...new Set(mine.options.flatMap((option) => option.departmentIds))]
            : [];
        const subordinateCount =
            departmentIds.length === 0
                ? 0
                : (
                      await this.reader.listActiveEmployees({
                          departmentIds,
                          excludedUserId: userId,
                          limit: 1,
                          offset: 0,
                      })
                  ).total;
        return {
            department: employee.department,
            manager: employee.manager,
            isHead: mine.isHead,
            myDepartments: mine.options.map((option) => ({ ...option })),
            subordinateCount,
        };
    }
}
