import { Inject, Injectable } from '@nestjs/common';
import { ACCESS_SCOPE_RESOLVER } from '../../../auth/auth.tokens';
import type { MeetingTranscript } from '../domain/meeting-transcript';
import {
    TranscriptAccessPolicy,
    type TranscriptOwnerScope,
} from '../domain/ports/transcript-access-policy.port';

/** The part of the auth facade (`AccessScopeResolver`) this module needs. */
export interface TranscriptScopeResolver {
    resolve(userId: string, permission: string): Promise<TranscriptOwnerScope>;
}

/** Rights come from roles: `transcripts.read` / `transcripts.update` with their scopes. */
@Injectable()
export class RoleBasedTranscriptAccessPolicy extends TranscriptAccessPolicy {
    constructor(@Inject(ACCESS_SCOPE_RESOLVER) private readonly scopes: TranscriptScopeResolver) {
        super();
    }

    async canRead(actorId: string, transcript: MeetingTranscript): Promise<boolean> {
        return (await this.readScope(actorId)).includes([transcript.ownerId]);
    }

    async canUpdate(actorId: string, transcript: MeetingTranscript): Promise<boolean> {
        const scope = await this.scopes.resolve(actorId, 'transcripts.update');
        return scope.includes([transcript.ownerId]);
    }

    readScope(actorId: string): Promise<TranscriptOwnerScope> {
        return this.scopes.resolve(actorId, 'transcripts.read');
    }
}
