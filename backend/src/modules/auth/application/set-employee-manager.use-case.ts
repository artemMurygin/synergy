import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import type { EmployeeView } from '../domain/employee-view';
import { EmployeeNotFoundError, ManagerCycleError, ManagerInvalidError } from '../domain/errors';
import { AdminLock } from '../domain/ports/admin-lock.port';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { HierarchyQuery } from '../domain/ports/hierarchy-query.port';
import { UserProfileRepository } from '../domain/ports/user-profile-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';

/**
 * Sets or clears (null) the direct manager of an employee. The manager must exist, be active
 * and differ from the employee; an assignment that closes a cycle is rejected. The check runs
 * under the global admin lock, which dismissal takes too, so two concurrent assignments or an
 * assignment racing a dismissal cannot leave a cycle or a dismissed manager.
 */
@Injectable()
export class SetEmployeeManagerUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly profiles: UserProfileRepository,
        private readonly hierarchy: HierarchyQuery,
        private readonly lock: AdminLock,
        private readonly employees: EmployeeQuery,
        private readonly tx: TransactionRunnerPort,
    ) {}

    async execute(employeeId: string, managerId: string | null): Promise<EmployeeView> {
        return this.tx.run(async () => {
            await this.assign(employeeId, managerId);
            const employee = await this.employees.findById(employeeId);
            if (employee === null) throw new EmployeeNotFoundError();
            return employee;
        });
    }

    /** The checks and the write, for callers that already run inside a transaction. */
    async assign(employeeId: string, managerId: string | null): Promise<void> {
        if (managerId !== null) {
            // Cheap checks first, no lock needed for them.
            if (managerId === employeeId) throw new ManagerInvalidError('the employee himself');
            await this.lock.acquire();
        }
        if ((await this.users.findById(employeeId)) === null) throw new EmployeeNotFoundError();
        if (managerId !== null) {
            const manager = await this.users.findById(managerId);
            if (manager === null) throw new ManagerInvalidError('not found');
            if (!manager.isActive) throw new ManagerInvalidError('dismissed');
            const chain = await this.hierarchy.managerChain(managerId);
            if (chain.includes(employeeId)) throw new ManagerCycleError();
        }
        await this.profiles.setManager(employeeId, managerId);
    }
}
