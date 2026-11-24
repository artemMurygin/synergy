import { ArgumentInvalidError } from '../errors';
import { RunAttachments } from './run-attachments';

export interface AgentRunContextProps {
    readonly userId: string;
    readonly threadId: string;
    /** Collector of the files of the answer; a new empty one when not given. */
    readonly attachments?: RunAttachments;
    /** Called with the error of a failed finish action (the layer that runs the agent logs it). */
    readonly onFinishError?: (error: unknown) => void;
}

/** Immutable context of one agent run, passed to capability factories and their tools. */
export class AgentRunContext {
    readonly userId: string;
    readonly threadId: string;
    /** The collector itself accumulates the files of this run; the reference never changes. */
    readonly attachments: RunAttachments;

    private readonly onFinishError: ((error: unknown) => void) | undefined;
    private readonly finishActions: (() => void | Promise<void>)[] = [];

    private constructor(props: AgentRunContextProps) {
        this.userId = props.userId;
        this.threadId = props.threadId;
        this.attachments = props.attachments ?? RunAttachments.create();
        this.onFinishError = props.onFinishError;
        Object.freeze(this);
    }

    static create(props: AgentRunContextProps): AgentRunContext {
        if (props.userId.trim() === '') {
            throw new ArgumentInvalidError('AgentRunContext userId must not be empty');
        }
        if (props.threadId.trim() === '') {
            throw new ArgumentInvalidError('AgentRunContext threadId must not be empty');
        }
        return new AgentRunContext(props);
    }

    /** Registers an action (e.g. cleanup of the run workspace) to be executed by finish(). */
    onFinish(action: () => void | Promise<void>): void {
        this.finishActions.push(action);
    }

    /** Runs every registered action exactly once; a failing action does not stop the others. */
    async finish(): Promise<void> {
        const actions = this.finishActions.splice(0);
        for (const action of actions) {
            try {
                await action();
            } catch (error) {
                // Cleanup is best-effort: report the failure and go on with the other actions.
                this.onFinishError?.(error);
            }
        }
    }
}
