import { Injectable } from '@nestjs/common';
import { MeetingTranscriptRepositoryPort } from '../domain/ports/meeting-transcript-repository.port';
import { TranscriptSegmentRepositoryPort } from '../domain/ports/transcript-segment-repository.port';
import { TranscriptAccessPolicy } from '../domain/ports/transcript-access-policy.port';
import { summarizeSpeakers } from '../domain/speaker-summary';
import { loadAccessibleTranscript } from './load-accessible-transcript';
import {
    isFinishedTranscript,
    toMeetingTranscriptView,
    type MeetingTranscriptOfOwnerInput,
    type MeetingTranscriptView,
} from './meeting-transcript-view';

/**
 * Статус, сегменты и собеседники с именами и временем речи. Не зависит от файла, поэтому
 * работает и после его удаления. 404 — вне `transcripts.read`.
 */
@Injectable()
export class GetMeetingTranscriptUseCase {
    constructor(
        private readonly transcripts: MeetingTranscriptRepositoryPort,
        private readonly segments: TranscriptSegmentRepositoryPort,
        private readonly policy: TranscriptAccessPolicy,
    ) {}

    async execute({
        ownerId,
        fileId,
    }: MeetingTranscriptOfOwnerInput): Promise<MeetingTranscriptView> {
        const transcript = await loadAccessibleTranscript(
            this.transcripts,
            this.policy,
            ownerId,
            fileId,
            'read',
        );
        if (!isFinishedTranscript(transcript)) return toMeetingTranscriptView(transcript, null);
        const [segments, stats] = await Promise.all([
            this.segments.readAll(fileId),
            this.segments.speakerStats(fileId),
        ]);
        return toMeetingTranscriptView(transcript, {
            segments,
            speakers: summarizeSpeakers(transcript.speakerCount, transcript.speakerNames, stats),
        });
    }
}
