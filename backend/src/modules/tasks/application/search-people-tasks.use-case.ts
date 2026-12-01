import { Injectable } from '@nestjs/common';
import type { PaginationQuery } from '../../../shared/http/pagination.schema';
import type { Actor } from '../domain/actor';
import { TaskDepartmentNotFoundError } from '../domain/errors';
import { DepartmentMembersPort } from '../domain/ports/department-members.port';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskFilter, type TaskFilterInput } from '../domain/task-filter';
import type { TaskSort } from '../domain/task-sort';
import { ListTasksUseCase, type TaskListResult } from './list-tasks.use-case';

export interface PeopleTasksQuery {
    filter: Omit<TaskFilterInput, 'assigneeIds'>;
    departmentIds?: readonly string[];
    assigneeIds?: readonly string[];
    excludeMe: boolean;
}

export interface PeopleTasksResult extends TaskListResult {
    /** The read scope does not cover every assignee that was searched for. */
    partial: boolean;
}

/** Tasks of people picked by departments and/or ids: assignee in the resolved set, visibility by readScope. */
@Injectable()
export class SearchPeopleTasksUseCase {
    constructor(
        private readonly departments: DepartmentMembersPort,
        private readonly list: ListTasksUseCase,
        private readonly policy: TaskAccessPolicy,
    ) {}

    async execute(
        actor: Actor,
        query: PeopleTasksQuery,
        sort: TaskSort,
        page: PaginationQuery,
    ): Promise<PeopleTasksResult> {
        const people = await this.resolvePeople(actor, query);
        if (people === undefined) {
            const result = await this.list.execute(actor, TaskFilter.of(query.filter), sort, page);
            return { ...result, partial: false };
        }
        if (people.length === 0) {
            return { items: [], total: 0, limit: page.limit, page: page.page, partial: false };
        }
        const filter = TaskFilter.of({ ...query.filter, assigneeIds: people });
        const result = await this.list.execute(actor, filter, sort, page);
        const scope = await this.policy.readScope(actor);
        const partial = !scope.isAll && people.some((id) => !scope.userIds.has(id));
        return { ...result, partial };
    }

    /** undefined: no condition by people; an empty list: nobody matches. */
    private async resolvePeople(
        actor: Actor,
        query: PeopleTasksQuery,
    ): Promise<string[] | undefined> {
        const { departmentIds, assigneeIds, excludeMe } = query;
        if (departmentIds === undefined && assigneeIds === undefined) return undefined;
        let people: Set<string> | undefined;
        if (departmentIds !== undefined) {
            const resolved = await this.departments.resolve(departmentIds);
            if (resolved.unknownDepartmentIds.length > 0) {
                throw new TaskDepartmentNotFoundError(resolved.unknownDepartmentIds);
            }
            people = new Set(resolved.memberIds);
        }
        if (assigneeIds !== undefined) {
            const requested = new Set(assigneeIds);
            people =
                people === undefined
                    ? requested
                    : new Set([...people].filter((id) => requested.has(id)));
        }
        const result = people ?? new Set<string>();
        if (excludeMe) result.delete(actor.userId);
        return [...result];
    }
}
