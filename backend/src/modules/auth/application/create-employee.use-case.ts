import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { RoleNotFoundError } from '../domain/access/errors';
import { Email } from '../domain/email';
import type { EmployeeView } from '../domain/employee-view';
import { EmployeeNotFoundError } from '../domain/errors';
import { Login } from '../domain/login';
import { PersonName } from '../domain/person-name';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { ProvisionEmployee } from './provision-employee';
import { SetEmployeeManagerUseCase } from './set-employee-manager.use-case';

export interface CreateEmployeeInput {
    login: string;
    lastName: string;
    firstName: string;
    middleName?: string;
    departmentId?: string;
    position?: string;
    email?: string;
    scrmEmployeeId?: string;
    /** Direct manager: an existing active employee. */
    managerId?: string;
    /** Ids of the roles to assign; an unknown one rejects the whole request (ROLE_NOT_FOUND). */
    roleIds?: string[];
}

export interface CreateEmployeeResult {
    employee: EmployeeView;
    /** Shown once; neither stored in plain text nor returned again. */
    temporaryPassword: string;
}

@Injectable()
export class CreateEmployeeUseCase {
    constructor(
        private readonly provision: ProvisionEmployee,
        private readonly employees: EmployeeQuery,
        private readonly tx: TransactionRunnerPort,
        private readonly setManager: SetEmployeeManagerUseCase,
        private readonly roles: RoleRepository,
    ) {}

    async execute(input: CreateEmployeeInput): Promise<CreateEmployeeResult> {
        // Value objects first: invalid input fails before any hashing or writing.
        const login = Login.of(input.login);
        const name = PersonName.of({
            lastName: input.lastName,
            firstName: input.firstName,
            middleName: input.middleName,
        });
        const email = Email.optional(input.email);
        const requestedRoleIds = [...new Set(input.roleIds ?? [])];

        return this.tx.run(async () => {
            const found = await this.roles.findByIds(requestedRoleIds);
            if (found.length !== requestedRoleIds.length) throw new RoleNotFoundError();
            // `employee` is implicit for everyone and is not stored as an assignment.
            const roleIds = found.filter((role) => role.systemKey !== 'employee').map((r) => r.id);
            const created = await this.provision.execute({
                login,
                name,
                departmentId: emptyToUndefined(input.departmentId),
                position: emptyToUndefined(input.position),
                email,
                scrmEmployeeId: emptyToUndefined(input.scrmEmployeeId),
                roles: [],
                roleIds,
            });
            if (input.managerId !== undefined) {
                await this.setManager.assign(created.userId, input.managerId);
            }
            const employee = await this.employees.findById(created.userId);
            if (employee === null || created.generatedPassword === undefined) {
                throw new EmployeeNotFoundError();
            }
            return { employee, temporaryPassword: created.generatedPassword };
        });
    }
}

function emptyToUndefined(raw: string | undefined): string | undefined {
    const value = raw?.trim();
    return value === undefined || value.length === 0 ? undefined : value;
}
