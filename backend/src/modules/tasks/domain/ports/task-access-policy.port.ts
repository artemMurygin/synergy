import type { Actor } from '../actor';
import type { OwnerScope } from '../owner-scope';
import type { Task } from '../task';

export abstract class TaskAccessPolicy {
    abstract canRead(actor: Actor, task: Task): Promise<boolean>;
    abstract canUpdate(actor: Actor, task: Task): Promise<boolean>;
    abstract canDelete(actor: Actor, task: Task): Promise<boolean>;
    abstract canCreate(actor: Actor): Promise<boolean>;
    /** Owners whose tasks the actor may read; used to narrow lists. */
    abstract readScope(actor: Actor): Promise<OwnerScope>;
}
