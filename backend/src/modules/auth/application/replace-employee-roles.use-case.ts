import { Injectable } from '@nestjs/common';
import { RoleNotFoundError } from '../domain/access/errors';
import type { EmployeeView } from '../domain/employee-view';
import { AdminSelfRemovalForbiddenError, EmployeeNotFoundError } from '../domain/errors';
import { Clock } from '../domain/ports/clock.port';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';
import { ActiveAdminGuard } from './active-admin-guard';
import { RoleAudit } from './role-audit';

/**
 * Replaces the whole set of explicitly assigned roles of an employee by role ids. The implicit
 * `employee` role is never stored. Keeps at least one active admin and does not let the actor
 * remove admin from himself. Unknown ids reject the request before anything is written.
 */
@Injectable()
export class ReplaceEmployeeRolesUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly guard: ActiveAdminGuard,
        private readonly employees: EmployeeQuery,
        private readonly roles: RoleRepository,
        private readonly audit: RoleAudit,
        private readonly clock: Clock,
    ) {}

    async execute(
        actorId: string,
        employeeId: string,
        roleIds: readonly string[],
    ): Promise<EmployeeView> {
        const requested = [...new Set(roleIds)];
        // The guard runs the change and the check under the admin lock in one transaction.
        await this.guard.run(async () => {
            const user = await this.users.findById(employeeId);
            if (user === null) throw new EmployeeNotFoundError();

            const found = await this.roles.findByIds(requested);
            if (found.length !== requested.length) throw new RoleNotFoundError();
            // `employee` is implicit for everyone: it is not stored as an assignment.
            const next = found.filter((role) => role.systemKey !== 'employee').map((r) => r.id);

            const current = user.roleIds;
            if (actorId === employeeId) {
                const adminIds = (await this.roles.findByIds(current))
                    .filter((role) => role.systemKey === 'admin')
                    .map((role) => role.id);
                if (adminIds.some((id) => !next.includes(id))) {
                    throw new AdminSelfRemovalForbiddenError();
                }
            }

            await this.users.replaceRoleIds(employeeId, next);

            const now = this.clock.now();
            const changed = [
                ...next.filter((id) => !current.includes(id)),
                ...current.filter((id) => !next.includes(id)),
            ];
            for (const roleId of changed) {
                await this.audit.record('assigned', roleId, actorId, now);
            }
        });
        const employee = await this.employees.findById(employeeId);
        if (employee === null) throw new EmployeeNotFoundError();
        return employee;
    }
}
