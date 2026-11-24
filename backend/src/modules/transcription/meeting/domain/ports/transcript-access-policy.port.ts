import type { MeetingTranscript } from '../meeting-transcript';

/** Owners whose transcripts an actor may reach: everyone, or a set of user ids. */
export interface TranscriptOwnerScope {
    readonly isAll: boolean;
    includes(ownerIds: readonly string[]): boolean;
}

/**
 * Who may read and change a transcript. The owner of a transcript is its `ownerId`.
 * Event subscribers do not check rights: they act for the system.
 */
export abstract class TranscriptAccessPolicy {
    abstract canRead(actorId: string, transcript: MeetingTranscript): Promise<boolean>;
    abstract canUpdate(actorId: string, transcript: MeetingTranscript): Promise<boolean>;
    abstract readScope(actorId: string): Promise<TranscriptOwnerScope>;
}
