import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { RoleInUseError, RoleNotFoundError } from '../domain/access/errors';
import { Clock } from '../domain/ports/clock.port';
import { RoleQuery } from '../domain/ports/role-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { RoleAudit } from './role-audit';

/** Deletes a free custom role. A system role is protected; an assigned role is refused with the number of assignments. */
@Injectable()
export class DeleteRoleUseCase {
    constructor(
        private readonly roles: RoleRepository,
        private readonly query: RoleQuery,
        private readonly tx: TransactionRunnerPort,
        private readonly audit: RoleAudit,
        private readonly clock: Clock,
    ) {}

    async execute(actorId: string, roleId: string): Promise<void> {
        await this.tx.run(async () => {
            const role = await this.roles.findById(roleId);
            if (role === null) throw new RoleNotFoundError();
            role.assertDeletable();
            const count = await this.query.countAssignments(role.id);
            if (count > 0) throw new RoleInUseError(count);
            await this.roles.delete(role.id);
            await this.audit.record('deleted', role.id, actorId, this.clock.now());
        });
    }
}
