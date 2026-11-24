import { BaseError } from '../../../shared/errors';

export const TASK_ACCESS_DENIED = 'TASK_ACCESS_DENIED';

/**
 * Raised when the task is visible to the user but the action is not allowed (403).
 * An invisible task is reported as TaskNotFoundError instead.
 */
export class TaskAccessDeniedError extends BaseError {
    readonly code = TASK_ACCESS_DENIED;

    constructor(
        readonly userId: string,
        readonly action: 'read' | 'update' | 'delete' | 'create',
        readonly taskId?: string,
    ) {
        super(
            taskId === undefined
                ? `User ${userId} may not ${action} tasks`
                : `User ${userId} may not ${action} task ${taskId}`,
        );
    }
}
