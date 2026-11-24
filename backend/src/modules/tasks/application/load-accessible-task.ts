import type { Actor } from '../domain/actor';
import { TaskAccessDeniedError } from '../domain/access-denied.error';
import { TaskNotFoundError } from '../domain/errors';
import type { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import type { TaskRepository } from '../domain/ports/task-repository.port';
import type { Task } from '../domain/task';

/**
 * Loads a task for an action. A task the actor cannot read is reported as missing (404),
 * a visible one without the right for the action as access denied (403).
 */
export async function loadAccessibleTask(
    tasks: TaskRepository,
    policy: TaskAccessPolicy,
    actor: Actor,
    id: string,
    action: 'read' | 'update' | 'delete',
): Promise<Task> {
    const task = await tasks.findById(id);
    if (task === null || !(await policy.canRead(actor, task))) throw new TaskNotFoundError(id);
    if (action === 'update' && !(await policy.canUpdate(actor, task))) {
        throw new TaskAccessDeniedError(actor.userId, action, id);
    }
    if (action === 'delete' && !(await policy.canDelete(actor, task))) {
        throw new TaskAccessDeniedError(actor.userId, action, id);
    }
    return task;
}
