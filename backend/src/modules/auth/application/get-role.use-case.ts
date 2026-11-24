import { Injectable } from '@nestjs/common';
import { RoleNotFoundError } from '../domain/access/errors';
import { RoleQuery } from '../domain/ports/role-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { toRoleView, type RoleView } from '../domain/role-view';

@Injectable()
export class GetRoleUseCase {
    constructor(
        private readonly roles: RoleRepository,
        private readonly query: RoleQuery,
    ) {}

    async execute(roleId: string): Promise<RoleView> {
        const role = await this.roles.findById(roleId);
        if (role === null) throw new RoleNotFoundError();
        return toRoleView(role, await this.query.countAssignments(role.id));
    }
}
