import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { RoleNameTakenError, RoleNotFoundError } from '../domain/access/errors';
import { RoleName } from '../domain/access/role-name';
import { Clock } from '../domain/ports/clock.port';
import { RoleQuery } from '../domain/ports/role-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { toRoleView, type RoleView } from '../domain/role-view';
import { parseGrants, type RawGrant } from './parse-grants';
import { RoleAudit } from './role-audit';

export interface UpdateRoleInput {
    name?: string;
    description?: string;
    /** Replaces the whole grant set when present. */
    grants?: readonly RawGrant[];
}

/**
 * Changes a role. The grant set is replaced as a whole. The admin role accepts no change;
 * the other system roles keep their name but may change description and grants.
 */
@Injectable()
export class UpdateRoleUseCase {
    constructor(
        private readonly roles: RoleRepository,
        private readonly query: RoleQuery,
        private readonly tx: TransactionRunnerPort,
        private readonly audit: RoleAudit,
        private readonly clock: Clock,
    ) {}

    async execute(actorId: string, roleId: string, input: UpdateRoleInput): Promise<RoleView> {
        // Input is validated before anything is read or written.
        const name = input.name === undefined ? undefined : RoleName.of(input.name);
        const grants = input.grants === undefined ? undefined : parseGrants(input.grants);
        const now = this.clock.now();

        return this.tx.run(async () => {
            const role = await this.roles.findById(roleId);
            if (role === null) throw new RoleNotFoundError();
            if (role.systemKey === 'admin') {
                // The aggregate refuses every change of the admin role.
                role.changeDescription(role.description, now);
            }
            if (name !== undefined && name.value !== role.name.value) {
                if (!name.equals(role.name)) {
                    const taken = await this.roles.findByNameKey(name.key);
                    if (taken !== null && taken.id !== role.id) throw new RoleNameTakenError();
                }
                role.rename(name, now);
            }
            if (input.description !== undefined) role.changeDescription(input.description, now);
            if (grants !== undefined) role.replaceGrants(grants, now);
            await this.roles.save(role);
            await this.audit.record('updated', role.id, actorId, now);
            return toRoleView(role, await this.query.countAssignments(role.id));
        });
    }
}
