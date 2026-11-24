import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { AccessRole } from '../domain/access/access-role';
import { RoleNameTakenError } from '../domain/access/errors';
import { RoleName } from '../domain/access/role-name';
import { Clock } from '../domain/ports/clock.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { toRoleView, type RoleView } from '../domain/role-view';
import { parseGrants, type RawGrant } from './parse-grants';
import { RoleAudit } from './role-audit';

export interface CreateRoleInput {
    name: string;
    description: string;
    grants: readonly RawGrant[];
}

/** Creates a custom role. The name is unique by trim + lower case; the grants are validated against the catalog. */
@Injectable()
export class CreateRoleUseCase {
    constructor(
        private readonly roles: RoleRepository,
        private readonly tx: TransactionRunnerPort,
        private readonly audit: RoleAudit,
        private readonly clock: Clock,
    ) {}

    async execute(actorId: string, input: CreateRoleInput): Promise<RoleView> {
        const name = RoleName.of(input.name);
        const now = this.clock.now();
        const role = AccessRole.create({
            id: randomUUID(),
            name,
            description: input.description,
            grants: parseGrants(input.grants),
            now,
        });
        await this.tx.run(async () => {
            if ((await this.roles.findByNameKey(name.key)) !== null) throw new RoleNameTakenError();
            await this.roles.save(role);
            await this.audit.record('created', role.id, actorId, now);
        });
        return toRoleView(role, 0);
    }
}
