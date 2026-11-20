import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Call } from '../../domain/entities/call.entity';
import { CallTranscript } from '../../domain/entities/call-transcript.entity';
import { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { CallNotFoundError, TranscriptNotLoadedError } from '../../domain/errors';
import { type CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { type CallTranscriptRepositoryPort } from '../../domain/ports/call-transcript-repository.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { toCall } from '../mappers/call-summary-dto.mapper';
import { createCardDto } from '../test-support/call-card-dto';
import { GetCallTranscriptUseCase } from './get-call-transcript.use-case';

const callId = new CallId(42);

interface Fixture {
    callRepository: { findByFilter: Mock<CallRepositoryPort['findByFilter']> };
    transcriptRepository: { findByCallId: Mock<CallTranscriptRepositoryPort['findByCallId']> };
    useCase: GetCallTranscriptUseCase;
}

function buildCall(synced: boolean): Call {
    const call = toCall(createCardDto(42));
    if (synced) {
        call.markDetailSynced(new Date(), call.currentDetailVersion);
    }
    return call;
}

function createFixture(): Fixture {
    const callRepository = {
        findByFilter: vi.fn<CallRepositoryPort['findByFilter']>().mockResolvedValue([]),
    };
    const transcriptRepository = {
        findByCallId: vi.fn<CallTranscriptRepositoryPort['findByCallId']>().mockResolvedValue(null),
    };
    const useCase = new GetCallTranscriptUseCase(
        callRepository as unknown as CallRepositoryPort,
        transcriptRepository as unknown as CallTranscriptRepositoryPort,
    );
    return { callRepository, transcriptRepository, useCase };
}

describe('GetCallTranscriptUseCase', () => {
    it('returns stored lines of a call with synced detail, reading only the database', async () => {
        const { callRepository, transcriptRepository, useCase } = createFixture();
        const line = new CallTranscriptLine({
            callId: 42,
            lineId: 100,
            lineIndex: 0,
            speakerName: 'Иванов',
            speakerRole: 'manager',
            startTimeSeconds: 0,
            endTimeSeconds: 3,
            text: 'Здравствуйте',
        });
        callRepository.findByFilter.mockResolvedValue([buildCall(true)]);
        transcriptRepository.findByCallId.mockResolvedValue(
            CallTranscript.create({ callId, lines: [line] }),
        );

        const result = await useCase.execute(callId);

        expect(result).toEqual([line]);
    });

    it('returns an empty list for a synced call without stored transcript (remote 404)', async () => {
        const { callRepository, useCase } = createFixture();
        callRepository.findByFilter.mockResolvedValue([buildCall(true)]);

        await expect(useCase.execute(callId)).resolves.toEqual([]);
    });

    it('throws TranscriptNotLoadedError for a call without synced detail', async () => {
        const { callRepository, transcriptRepository, useCase } = createFixture();
        callRepository.findByFilter.mockResolvedValue([buildCall(false)]);

        await expect(useCase.execute(callId)).rejects.toThrow(TranscriptNotLoadedError);
        expect(transcriptRepository.findByCallId).not.toHaveBeenCalled();
    });

    it('throws CallNotFoundError for an unknown callId', async () => {
        const { useCase } = createFixture();

        await expect(useCase.execute(callId)).rejects.toThrow(CallNotFoundError);
    });
});
