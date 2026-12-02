import { Injectable } from '@nestjs/common';
import {
    DepartmentChoiceRequiredError,
    DepartmentNotFoundError,
    EmployeeNotFoundError,
} from '../domain/errors';
import { MyDepartmentOptions } from '../domain/org/my-department-options';
import type {
    OrgDepartmentNode,
    OrgDepartmentRef,
    OrgEmployeesPage,
} from '../domain/org/org-structure-view';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { OrgStructureReaderPort } from '../domain/ports/org-structure-reader.port';

export interface ListOrgEmployeesInput {
    scope: 'subordinates' | 'department';
    departmentId?: string;
    query?: string;
    limit: number;
    page: number;
}

/** Subordinates of the user, or the employees of a department he is allowed to see. */
@Injectable()
export class ListOrgEmployeesUseCase {
    constructor(
        private readonly employees: EmployeeQuery,
        private readonly reader: OrgStructureReaderPort,
    ) {}

    async execute(userId: string, input: ListOrgEmployeesInput): Promise<OrgEmployeesPage> {
        const employee = await this.employees.findById(userId);
        if (employee === null) throw new EmployeeNotFoundError();
        const nodes = await this.reader.findHeadedSubtrees(userId);
        const mine = MyDepartmentOptions.of(nodes, employee.department);
        const offset = input.page * input.limit;
        if (input.scope === 'subordinates') {
            if (!mine.isHead) return { employees: [], total: 0, hasMore: false };
            const departmentIds = [...new Set(mine.options.flatMap((o) => o.departmentIds))];
            return this.read(departmentIds, userId, input, offset);
        }
        const departmentIds =
            input.departmentId === undefined
                ? this.onlyOption(mine)
                : accessibleSubtree(nodes, employee.department, input.departmentId);
        return this.read(departmentIds, undefined, input, offset);
    }

    private onlyOption(mine: MyDepartmentOptions): string[] {
        if (mine.options.length === 0) throw new DepartmentNotFoundError();
        const [only] = mine.options;
        if (mine.options.length > 1) {
            throw new DepartmentChoiceRequiredError(mine.options.map((o) => o.name));
        }
        return only.departmentIds;
    }

    private async read(
        departmentIds: string[],
        excludedUserId: string | undefined,
        input: ListOrgEmployeesInput,
        offset: number,
    ): Promise<OrgEmployeesPage> {
        const { employees, total } = await this.reader.listActiveEmployees({
            departmentIds,
            excludedUserId,
            query: input.query,
            limit: input.limit,
            offset,
        });
        return { employees, total, hasMore: offset + employees.length < total };
    }
}

/** A headed department with everything nested, or the own department alone; anything else does not exist. */
function accessibleSubtree(
    nodes: readonly OrgDepartmentNode[],
    own: OrgDepartmentRef | null,
    departmentId: string,
): string[] {
    if (nodes.some((node) => node.id === departmentId)) {
        const seen = new Set<string>([departmentId]);
        const queue = [departmentId];
        for (const current of queue) {
            for (const node of nodes) {
                if (node.parentId !== current || seen.has(node.id)) continue;
                seen.add(node.id);
                queue.push(node.id);
            }
        }
        return queue;
    }
    if (own !== null && own.id === departmentId) return [own.id];
    throw new DepartmentNotFoundError();
}
