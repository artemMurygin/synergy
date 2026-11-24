import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { MeetingTranscriptRepositoryPort } from '../domain/ports/meeting-transcript-repository.port';
import { TranscriptSegmentRepositoryPort } from '../domain/ports/transcript-segment-repository.port';
import { TranscriptAccessPolicy } from '../domain/ports/transcript-access-policy.port';
import type { SpeakerAssignmentInput } from '../domain/speaker-assignment';
import { summarizeSpeakers, type SpeakerSummary } from '../domain/speaker-summary';
import { loadAccessibleTranscript } from './load-accessible-transcript';

export interface RenameSpeakersInput {
    ownerId: string;
    fileId: string;
    assignments: readonly SpeakerAssignmentInput[];
}

/**
 * Назначает имена собеседникам одним вызовом: всё или ничего. 404 — недоступна или нет, 403 — нет `transcripts.update`,
 * 409 — не `completed`, 422 — неизвестный собеседник или некорректное имя.
 * Возвращает всех собеседников с именами и временем речи.
 */
@Injectable()
export class RenameSpeakersUseCase {
    constructor(
        private readonly transcripts: MeetingTranscriptRepositoryPort,
        private readonly segments: TranscriptSegmentRepositoryPort,
        private readonly transactions: TransactionRunnerPort,
        private readonly policy: TranscriptAccessPolicy,
    ) {}

    async execute({
        ownerId,
        fileId,
        assignments,
    }: RenameSpeakersInput): Promise<SpeakerSummary[]> {
        const transcript = await this.transactions.run(async () => {
            const current = await loadAccessibleTranscript(
                this.transcripts,
                this.policy,
                ownerId,
                fileId,
                'update',
                true,
            );
            current.assignSpeakers(assignments);
            await this.transcripts.save(current);
            return current;
        });
        const stats = await this.segments.speakerStats(fileId);
        return summarizeSpeakers(transcript.speakerCount, transcript.speakerNames, stats);
    }
}
