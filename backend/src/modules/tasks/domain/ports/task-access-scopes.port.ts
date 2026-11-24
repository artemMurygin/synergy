import type { OwnerScope } from '../owner-scope';

/** Permissions of the task module that the access catalog knows. */
export type TaskPermission = 'tasks.read' | 'tasks.update' | 'tasks.delete' | 'tasks.create';

/** Owners whose tasks a user reaches with a permission; empty without the right. */
export abstract class TaskAccessScopes {
    abstract resolve(userId: string, permission: TaskPermission): Promise<OwnerScope>;
}
