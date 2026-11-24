import type { MeetingTranscript } from '../domain/meeting-transcript';
import type { TranscriptAccessPolicy } from '../domain/ports/transcript-access-policy.port';
import type { MeetingTranscriptRepositoryPort } from '../domain/ports/meeting-transcript-repository.port';
import { MeetingTranscriptAccessDeniedError, MeetingTranscriptNotFoundError } from './errors';

/**
 * Loads a transcript for an actor. Missing and invisible (outside `transcripts.read`) are
 * indistinguishable: 404. A visible one without `transcripts.update` is refused with 403
 * when the action changes it. `lock` reads the row `FOR UPDATE` (inside a transaction).
 */
export async function loadAccessibleTranscript(
    transcripts: MeetingTranscriptRepositoryPort,
    policy: TranscriptAccessPolicy,
    actorId: string,
    fileId: string,
    action: 'read' | 'update',
    lock = false,
): Promise<MeetingTranscript> {
    const transcript = lock
        ? await transcripts.findByFileIdForUpdate(fileId)
        : await transcripts.findByFileId(fileId);
    if (transcript === null || !(await policy.canRead(actorId, transcript))) {
        throw new MeetingTranscriptNotFoundError(fileId);
    }
    if (action === 'update' && !(await policy.canUpdate(actorId, transcript))) {
        throw new MeetingTranscriptAccessDeniedError(fileId);
    }
    return transcript;
}
