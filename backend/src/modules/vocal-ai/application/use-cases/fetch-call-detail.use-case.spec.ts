import { describe, expect, it, vi } from 'vitest';
import type { Mock, MockInstance } from 'vitest';
import { PinoLogger } from 'nestjs-pino';
import { Call } from '../../domain/entities/call.entity';
import { VocalAiCallNotFoundError } from '../../domain/errors';
import { type CallRepositoryPort } from '../../domain/ports/call-repository.port';
import {
    type VocalAiCallDetailDto,
    type VocalAiGatewayPort,
} from '../../domain/ports/vocal-ai-gateway.port';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';
import { FetchCallDetailUseCase } from './fetch-call-detail.use-case';

const PROJECT_ID = 'project-1';
const CALL_ID = new CallId(7);
const SCORED_AT = new Date('2026-02-01T10:00:00.000Z');

function createDetailDto(): VocalAiCallDetailDto {
    return {
        callId: CALL_ID,
        projectId: PROJECT_ID,
        spaceId: 3,
        managerExternalId: 'm-1',
        manager: 'Manager',
        client: 'Client',
        callType: 'outgoing',
        connectionTitle: null,
        callCreatedAt: new Date('2026-01-31T10:00:00.000Z'),
        callCompletedAt: null,
        scoredAt: SCORED_AT,
        rescoredAt: null,
        mark: '0F0E0D0C-0000-4000-8000-000000000008',
        totalScore: 80,
        maxScore: 100,
        file: {
            fileId: '15',
            name: 'a',
            extension: 'mp3',
            sizeKb: 10,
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
        metricScores: [
            {
                metricId: 'metric-1',
                metricTitle: null,
                metricGroupId: 'group-1',
                scoreValue: 1,
                maxScore: 2,
                isSumScore: false,
                reason: null,
                recommendations: null,
                isException: false,
                citations: [100, 999, 101],
                editedBy: null,
                editedAt: null,
            },
        ],
        tags: [{ tagId: 'tag-1', tagTitle: null, tagValueId: 'value-1', tagValueText: null }],
        summaries: [
            { summaryTypeId: 'summary-1', summaryTitle: null, summaryText: 'secret summary' },
        ],
        groupScores: [{ groupId: 'group-1', groupTitle: null, scoreSum: 1, scoreSumMax: 2 }],
        transcriptLines: [
            {
                lineId: 100,
                lineIndex: 0,
                speakerName: 'Manager',
                speakerRole: 'manager',
                startTimeSeconds: 0,
                endTimeSeconds: 2,
                text: 'secret line one',
            },
            {
                lineId: 101,
                lineIndex: 1,
                speakerName: 'Client',
                speakerRole: 'client',
                startTimeSeconds: 2,
                endTimeSeconds: 4,
                text: 'secret line two',
            },
        ],
    };
}

function createStoredCall(): Call {
    return Call.create({
        callId: CALL_ID,
        projectId: PROJECT_ID,
        manager: null,
        managerExternalId: null,
        client: null,
        callType: null,
        connectionTitle: null,
        spaceId: null,
        callCreatedAt: null,
        callCompletedAt: null,
        scoredAt: SCORED_AT,
        rescoredAt: null,
        durationSeconds: null,
        mark: null,
        totalScore: null,
        maxScore: null,
        file: new CallFileInfo({
            fileId: null,
            name: null,
            extension: null,
            sizeKb: null,
            durationSeconds: null,
            isDeleted: false,
        }),
        speech: new CallSpeechStats({
            managerSpeed: null,
            managerPart: null,
            clientSpeed: null,
            clientPart: null,
        }),
        emotions: null,
        isTranscription: true,
        isScored: true,
        transcriptionFailedAttempts: 0,
        customFields: new CallCustomFields({}),
    });
}

interface Fixture {
    gateway: { getCallDetail: Mock<VocalAiGatewayPort['getCallDetail']> };
    callRepository: {
        saveDetail: Mock<CallRepositoryPort['saveDetail']>;
        markDetailSynced: Mock<CallRepositoryPort['markDetailSynced']>;
        findByFilter: Mock<CallRepositoryPort['findByFilter']>;
    };
    useCase: FetchCallDetailUseCase;
    warn: MockInstance;
}

function createFixture(): Fixture {
    const gateway = {
        getCallDetail: vi
            .fn<VocalAiGatewayPort['getCallDetail']>()
            .mockResolvedValue(createDetailDto()),
    };
    const callRepository = {
        saveDetail: vi.fn<CallRepositoryPort['saveDetail']>().mockResolvedValue(undefined),
        markDetailSynced: vi
            .fn<CallRepositoryPort['markDetailSynced']>()
            .mockResolvedValue(undefined),
        findByFilter: vi
            .fn<CallRepositoryPort['findByFilter']>()
            .mockResolvedValue([createStoredCall()]),
    };
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const warn = vi.spyOn(logger, 'warn');
    const useCase = new FetchCallDetailUseCase(
        gateway as unknown as VocalAiGatewayPort,
        callRepository as unknown as CallRepositoryPort,
        logger,
    );
    return { gateway, callRepository, useCase, warn };
}

describe('FetchCallDetailUseCase', () => {
    it('requests the detail and saves it with the detail version', async () => {
        const { gateway, callRepository, useCase } = createFixture();

        await useCase.execute(CALL_ID, PROJECT_ID);

        expect(gateway.getCallDetail).toHaveBeenCalledWith(CALL_ID, PROJECT_ID);
        expect(callRepository.saveDetail).toHaveBeenCalledTimes(1);
        const [call, transcript] = callRepository.saveDetail.mock.calls[0];
        expect(call.callId.value).toBe(7);
        expect(call.detailSyncedAt).toBeInstanceOf(Date);
        expect(call.detailVersion).toEqual(
            new CallDetailVersion({ scoredAt: SCORED_AT, rescoredAt: null, isTranscription: true }),
        );
        expect(call.groupScores).toHaveLength(1);
        expect(call.tags).toHaveLength(1);
        expect(call.summaries).toHaveLength(1);
        expect(transcript.lines.map((line) => line.lineId)).toEqual([100, 101]);
    });

    it('drops citations that point to foreign transcript lines and warns without personal data', async () => {
        const { callRepository, useCase, warn } = createFixture();

        await useCase.execute(CALL_ID, PROJECT_ID);

        const [call] = callRepository.saveDetail.mock.calls[0];
        expect(call.metricScores[0].citations).toEqual([100, 101]);
        expect(warn).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).not.toContain('secret');
        expect(logged).toContain('droppedCitations');
    });

    it('marks the detail as synced and warns on 404, without saving a transcript', async () => {
        const { gateway, callRepository, useCase, warn } = createFixture();
        gateway.getCallDetail.mockRejectedValue(new VocalAiCallNotFoundError(CALL_ID));

        await expect(useCase.execute(CALL_ID, PROJECT_ID)).resolves.toBeUndefined();

        expect(callRepository.saveDetail).not.toHaveBeenCalled();
        expect(callRepository.markDetailSynced).toHaveBeenCalledTimes(1);
        const [callId, at, version] = callRepository.markDetailSynced.mock.calls[0];
        expect(callId).toEqual(CALL_ID);
        expect(at).toBeInstanceOf(Date);
        expect(version).toEqual(
            new CallDetailVersion({ scoredAt: SCORED_AT, rescoredAt: null, isTranscription: true }),
        );
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('rethrows other errors so the queue can retry', async () => {
        const { gateway, callRepository, useCase } = createFixture();
        gateway.getCallDetail.mockRejectedValue(new Error('network'));

        await expect(useCase.execute(CALL_ID, PROJECT_ID)).rejects.toThrow('network');

        expect(callRepository.saveDetail).not.toHaveBeenCalled();
        expect(callRepository.markDetailSynced).not.toHaveBeenCalled();
    });

    it('rethrows a failed save', async () => {
        const { callRepository, useCase } = createFixture();
        callRepository.saveDetail.mockRejectedValue(new Error('db down'));

        await expect(useCase.execute(CALL_ID, PROJECT_ID)).rejects.toThrow('db down');
    });
});
