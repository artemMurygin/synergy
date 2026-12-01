import { Injectable } from '@nestjs/common';
import { GetOrgPositionUseCase } from '../../../auth/application/get-org-position.use-case';
import { ListOrgEmployeesUseCase } from '../../../auth/application/list-org-employees.use-case';
import {
    DepartmentChoiceRequiredError,
    DepartmentNotFoundError,
    EmployeeNotFoundError,
} from '../../../auth/domain/errors';
import {
    OrgDepartmentChoiceRequiredError,
    OrgDepartmentNotFoundError,
    OrgEmployeeNotFoundError,
} from '../../domain/org-structure.errors';
import {
    OrgStructurePort,
    type OrgEmployeesPage,
    type OrgEmployeesQuery,
    type OrgPosition,
} from '../../domain/ports/org-structure.port';

/** Adapter over the `auth` use cases: the position and the employees of the user, no contacts. */
@Injectable()
export class OrgStructure extends OrgStructurePort {
    constructor(
        private readonly getPosition: GetOrgPositionUseCase,
        private readonly listEmployees: ListOrgEmployeesUseCase,
    ) {
        super();
    }

    async position(userId: string): Promise<OrgPosition> {
        try {
            return await this.getPosition.execute(userId);
        } catch (error) {
            throw translate(error);
        }
    }

    async employees(userId: string, query: OrgEmployeesQuery): Promise<OrgEmployeesPage> {
        try {
            return await this.listEmployees.execute(userId, query);
        } catch (error) {
            throw translate(error);
        }
    }
}

function translate(error: unknown): unknown {
    if (error instanceof DepartmentNotFoundError) return new OrgDepartmentNotFoundError();
    if (error instanceof DepartmentChoiceRequiredError) {
        return new OrgDepartmentChoiceRequiredError(error.departmentNames);
    }
    if (error instanceof EmployeeNotFoundError) return new OrgEmployeeNotFoundError();
    return error;
}
