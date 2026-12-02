import { Injectable } from '@nestjs/common';
import { ListDepartmentMembersUseCase } from '../../auth/application/list-department-members.use-case';
import {
    DepartmentMembersPort,
    type ResolvedDepartmentMembers,
} from '../domain/ports/department-members.port';

@Injectable()
export class DepartmentMembers extends DepartmentMembersPort {
    constructor(private readonly members: ListDepartmentMembersUseCase) {
        super();
    }

    async resolve(departmentIds: readonly string[]): Promise<ResolvedDepartmentMembers> {
        const { memberIds, unknownDepartmentIds } = await this.members.execute([...departmentIds]);
        return { memberIds, unknownDepartmentIds };
    }
}
