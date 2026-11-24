import { Injectable } from '@nestjs/common';
import type { PaginationQuery } from '../../../shared/http/pagination.schema';
import type { Actor } from '../domain/actor';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskAttachmentRepository } from '../domain/ports/task-attachment-repository.port';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { UserDirectory } from '../domain/ports/user-directory.port';
import type { TaskFilter } from '../domain/task-filter';
import type { TaskSort } from '../domain/task-sort';
import { toTaskViews, type TaskSummary } from './task-view';

export interface TaskListResult {
    items: TaskSummary[];
    total: number;
    limit: number;
    page: number;
}

@Injectable()
export class ListTasksUseCase {
    constructor(
        private readonly tasks: TaskRepository,
        private readonly attachments: TaskAttachmentRepository,
        private readonly users: UserDirectory,
        private readonly policy: TaskAccessPolicy,
    ) {}

    /** Lists only tasks visible to the actor; an empty read scope yields an empty page without a query. */
    async execute(
        actor: Actor,
        filter: TaskFilter,
        sort: TaskSort,
        page: PaginationQuery,
    ): Promise<TaskListResult> {
        const scope = await this.policy.readScope(actor);
        if (scope.isEmpty) return { items: [], total: 0, limit: page.limit, page: page.page };
        const { items, total } = await this.tasks.list(filter, sort, page, scope);
        const counts = await this.attachments.countByTasks(items.map((task) => task.id));
        return {
            items: await toTaskViews(items, this.users, counts),
            total,
            limit: page.limit,
            page: page.page,
        };
    }
}
