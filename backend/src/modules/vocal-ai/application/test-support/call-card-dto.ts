import type { VocalAiCallCardDto } from '../../domain/ports/vocal-ai-gateway.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';

export function createCardDto(
    callId: number,
    projectId = 'project-1',
    overrides: Partial<VocalAiCallCardDto> = {},
): VocalAiCallCardDto {
    return {
        callId: new CallId(callId),
        projectId,
        spaceId: null,
        managerExternalId: null,
        manager: 'Manager',
        client: 'Client',
        callType: 'outgoing',
        connectionTitle: null,
        callCreatedAt: new Date('2026-01-01T00:00:00.000Z'),
        callCompletedAt: null,
        scoredAt: new Date('2026-01-01T00:10:00.000Z'),
        rescoredAt: null,
        mark: null,
        totalScore: 80,
        maxScore: 100,
        file: {
            fileId: null,
            name: null,
            extension: null,
            sizeKb: null,
            durationSeconds: 60,
            isDeleted: false,
        },
        speech: { managerSpeed: null, managerPart: null, clientSpeed: null, clientPart: null },
        emotions: null,
        isTranscription: true,
        isScored: true,
        transcriptionFailedAttempts: 0,
        fields: [null, null, null, null, null, null],
        fieldAi: null,
        additionalFields: null,
        callMetadata: null,
        metricScores: [],
        tags: [],
        summaries: [],
        ...overrides,
    };
}
