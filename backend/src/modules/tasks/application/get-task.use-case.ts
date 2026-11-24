import { Injectable } from '@nestjs/common';
import type { Actor } from '../domain/actor';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskAttachmentRepository } from '../domain/ports/task-attachment-repository.port';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { UserDirectory } from '../domain/ports/user-directory.port';
import { loadAccessibleTask } from './load-accessible-task';
import { toAttachmentView } from './attachment-view';
import { toTaskView, type TaskDetailsView } from './task-view';

@Injectable()
export class GetTaskUseCase {
    constructor(
        private readonly tasks: TaskRepository,
        private readonly attachments: TaskAttachmentRepository,
        private readonly users: UserDirectory,
        private readonly policy: TaskAccessPolicy,
    ) {}

    async execute(actor: Actor, id: string): Promise<TaskDetailsView> {
        const task = await loadAccessibleTask(this.tasks, this.policy, actor, id, 'read');
        const attachments = await this.attachments.listByTask(id);
        const view = await toTaskView(task, this.users, attachments.length);
        return { ...view, attachments: attachments.map(toAttachmentView) };
    }
}
