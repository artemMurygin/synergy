import { Injectable } from '@nestjs/common';
import type { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { CallNotFoundError, TranscriptNotLoadedError } from '../../domain/errors';
import { CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { CallTranscriptRepositoryPort } from '../../domain/ports/call-transcript-repository.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';

/** Reads the transcript from the local store only; never calls VocalAI. */
@Injectable()
export class GetCallTranscriptUseCase {
    constructor(
        private readonly callRepository: CallRepositoryPort,
        private readonly transcriptRepository: CallTranscriptRepositoryPort,
    ) {}

    async execute(callId: CallId): Promise<readonly CallTranscriptLine[]> {
        const call = (await this.callRepository.findByFilter({ callId, limit: 1 })).at(0);
        if (call === undefined) {
            throw new CallNotFoundError(callId);
        }
        if (call.detailSyncedAt === null) {
            throw new TranscriptNotLoadedError(callId);
        }
        const transcript = await this.transcriptRepository.findByCallId(callId);
        return transcript?.lines ?? [];
    }
}
