import type { CallDetailVersion } from '../value-objects/call-detail-version.value-object';

export interface CallDetailQueueItem {
    callId: number;
    projectId: string;
    version: CallDetailVersion;
}

export abstract class CallDetailQueuePort {
    /** Enqueues detail fetch jobs, deduplicated by `{callId, version}`. */
    abstract enqueue(items: readonly CallDetailQueueItem[]): Promise<void>;
}
