import { Injectable } from '@nestjs/common';
import type { Actor } from '../domain/actor';
import type { OwnerScope } from '../domain/owner-scope';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskAccessScopes } from '../domain/ports/task-access-scopes.port';
import type { Task } from '../domain/task';

/** Task owners for reading: creator, initiator, assignee and watchers. */
function readOwners(task: Task): string[] {
    return ownersForChange(task).concat(task.watcherIds);
}

/** Task owners for update and delete: the same, without watchers. */
function ownersForChange(task: Task): string[] {
    const owners = [task.creatorId, task.initiatorId];
    if (task.assigneeId !== null) owners.push(task.assigneeId);
    return owners;
}

/** Access by roles: a task is reachable when one of its owners falls into the user's scope. */
@Injectable()
export class RoleBasedTaskAccessPolicy extends TaskAccessPolicy {
    constructor(private readonly scopes: TaskAccessScopes) {
        super();
    }

    async canRead(actor: Actor, task: Task): Promise<boolean> {
        return (await this.scopes.resolve(actor.userId, 'tasks.read')).includes(readOwners(task));
    }

    async canUpdate(actor: Actor, task: Task): Promise<boolean> {
        return (await this.scopes.resolve(actor.userId, 'tasks.update')).includes(
            ownersForChange(task),
        );
    }

    async canDelete(actor: Actor, task: Task): Promise<boolean> {
        return (await this.scopes.resolve(actor.userId, 'tasks.delete')).includes(
            ownersForChange(task),
        );
    }

    async canCreate(actor: Actor): Promise<boolean> {
        return !(await this.scopes.resolve(actor.userId, 'tasks.create')).isEmpty;
    }

    readScope(actor: Actor): Promise<OwnerScope> {
        return this.scopes.resolve(actor.userId, 'tasks.read');
    }
}
