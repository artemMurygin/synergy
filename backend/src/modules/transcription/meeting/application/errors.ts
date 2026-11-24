import { BaseError, NotFoundError } from '../../../../shared/errors';

export const MeetingTranscriptApplicationErrorCode = {
    NotFound: 'MEETING_TRANSCRIPT_NOT_FOUND',
    AccessDenied: 'MEETING_TRANSCRIPT_ACCESS_DENIED',
} as const;

/** Расшифровки нет или она вне `transcripts.read`: ответ одинаковый, чтобы не раскрывать существование. */
export class MeetingTranscriptNotFoundError extends NotFoundError {
    override readonly code: string = MeetingTranscriptApplicationErrorCode.NotFound;

    constructor(readonly fileId: string) {
        super(`Meeting transcript ${fileId} not found`);
    }
}

/** The transcript is visible to the actor, but the role has no `transcripts.update` for it. */
export class MeetingTranscriptAccessDeniedError extends BaseError {
    readonly code: string = MeetingTranscriptApplicationErrorCode.AccessDenied;

    constructor(readonly fileId: string) {
        super(`Updating meeting transcript ${fileId} is not allowed`);
    }
}
