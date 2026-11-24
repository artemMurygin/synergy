import { Injectable } from '@nestjs/common';
import { RoleQuery } from '../domain/ports/role-query.port';
import { toRoleView, type RoleView } from '../domain/role-view';

@Injectable()
export class ListRolesUseCase {
    constructor(private readonly query: RoleQuery) {}

    async execute(): Promise<RoleView[]> {
        const items = await this.query.list();
        return items.map(({ role, assignmentCount }) => toRoleView(role, assignmentCount));
    }
}
