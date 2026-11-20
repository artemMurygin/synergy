import type { Call } from '../entities/call.entity';
import type { CallTranscript } from '../entities/call-transcript.entity';
import type { CallDetailVersion } from '../value-objects/call-detail-version.value-object';
import type { CallId } from '../value-objects/call-id.value-object';

export interface CallFilter {
    callId?: CallId;
    projectId?: string;
    manager?: string;
    callDateFrom?: Date;
    callDateTo?: Date;
    totalScoreMin?: number;
    totalScoreMax?: number;
    tagId?: string;
    metricId?: string;
    /** Capped again by the repository at its hard maximum. */
    limit?: number;
    offset?: number;
}

export interface CallStats {
    callCount: number;
    averageScore: number | null;
    problematicShare: number;
}

export interface PendingCallDetail {
    callId: number;
    version: CallDetailVersion;
}

/** Names from the reference data for the ids stored in a call; absent ids are not in the maps. */
export interface CallReferenceNames {
    metricTitles: ReadonlyMap<string, string>;
    groupNames: ReadonlyMap<string, string>;
    tagTitles: ReadonlyMap<string, string>;
    tagValues: ReadonlyMap<string, { value: string; description: string | null }>;
    summaryTitles: ReadonlyMap<string, string>;
}

export abstract class CallRepositoryPort {
    /**
     * Saves cards from the list endpoint: card, metric scores, tags and summaries (one
     * transaction per call). Does not touch the transcript or group scores. Resolves with the
     * callIds that could not be persisted, so the caller can retry them.
     */
    abstract saveFromList(calls: readonly Call[]): Promise<readonly CallId[]>;

    /**
     * Saves the full detail in one transaction: card, children, group scores, the transcript
     * and `detail_synced_at` / `detail_version`.
     */
    abstract saveDetail(call: Call, transcript: CallTranscript): Promise<void>;

    /** Marks the detail as synced without a transcript (e.g. VocalAI answered 404). */
    abstract markDetailSynced(callId: CallId, at: Date, version: CallDetailVersion): Promise<void>;

    /** Stored detail version per callId; `null` when the call has no synced detail. Unknown calls are absent. */
    abstract findDetailVersions(
        callIds: readonly number[],
    ): Promise<Map<number, CallDetailVersion | null>>;

    /** Calls with `detail_synced_at IS NULL` or a stale `detail_version`, at most `limit`. */
    abstract findPendingDetail(
        projectId: string,
        limit: number,
    ): Promise<readonly PendingCallDetail[]>;

    /** Reference names (metrics, groups, tags, tag values, summary types) for the call's stored ids. */
    abstract findReferenceNames(callId: CallId): Promise<CallReferenceNames>;

    abstract findByFilter(filter: CallFilter): Promise<Call[]>;

    abstract countByFilter(filter: CallFilter): Promise<number>;

    abstract aggregateStats(filter: CallFilter): Promise<CallStats>;
}
