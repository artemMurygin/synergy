import { Injectable } from '@nestjs/common';
import type { Actor } from '../domain/actor';
import { Clock } from '../domain/ports/clock.port';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { loadAccessibleTask } from './load-accessible-task';

@Injectable()
export class DeleteTaskUseCase {
    constructor(
        private readonly tasks: TaskRepository,
        private readonly policy: TaskAccessPolicy,
        private readonly clock: Clock,
    ) {}

    async execute(actor: Actor, id: string): Promise<void> {
        const task = await loadAccessibleTask(this.tasks, this.policy, actor, id, 'delete');
        task.softDelete(this.clock.now());
        await this.tasks.save(task);
    }
}
