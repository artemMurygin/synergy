import type { MeetingTranscript } from '../domain/meeting-transcript';
import {
    TranscriptAccessPolicy,
    type TranscriptOwnerScope,
} from '../domain/ports/transcript-access-policy.port';

type Reach = 'own' | 'all' | readonly string[];

function scopeOf(actorId: string, reach: Reach): TranscriptOwnerScope {
    if (reach === 'all') return { isAll: true, includes: () => true };
    const ids = new Set(reach === 'own' ? [actorId] : [actorId, ...reach]);
    return { isAll: false, includes: (owners) => owners.some((id) => ids.has(id)) };
}

/** Owner-only by default; a test widens `read` and `update` to `all` or to extra owner ids. */
export class FakeTranscriptAccessPolicy extends TranscriptAccessPolicy {
    read: Reach = 'own';
    update: Reach = 'own';

    canRead(actorId: string, transcript: MeetingTranscript): Promise<boolean> {
        return Promise.resolve(scopeOf(actorId, this.read).includes([transcript.ownerId]));
    }

    canUpdate(actorId: string, transcript: MeetingTranscript): Promise<boolean> {
        return Promise.resolve(scopeOf(actorId, this.update).includes([transcript.ownerId]));
    }

    readScope(actorId: string): Promise<TranscriptOwnerScope> {
        return Promise.resolve(scopeOf(actorId, this.read));
    }
}
