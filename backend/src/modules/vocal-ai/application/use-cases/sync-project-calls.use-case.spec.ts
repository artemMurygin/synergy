import { createVocalAiSettings } from '../../infrastructure/config/vocal-ai-settings.test-support';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { PinoLogger } from 'nestjs-pino';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { type CallDetailQueuePort } from '../../domain/ports/call-detail-queue.port';
import { type CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { type ReferenceRepositoryPort } from '../../domain/ports/reference-repository.port';
import { type SyncCursorRepositoryPort } from '../../domain/ports/sync-cursor-repository.port';
import { type VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import { createCardDto } from '../test-support/call-card-dto';
import { type BackfillProjectCallsUseCase } from './backfill-project-calls.use-case';
import { SyncProjectCallsUseCase } from './sync-project-calls.use-case';
import { type SyncReferenceDataUseCase } from './sync-reference-data.use-case';

type MockedFn<T extends (...args: never[]) => unknown> = Mock<T>;

const PROJECT_ID = 'project-1';
const SWEEP_BATCH = 500;

interface Fixture {
    gateway: { listCalls: MockedFn<VocalAiGatewayPort['listCalls']> };
    callRepository: {
        saveFromList: MockedFn<CallRepositoryPort['saveFromList']>;
        findDetailVersions: MockedFn<CallRepositoryPort['findDetailVersions']>;
        findPendingDetail: MockedFn<CallRepositoryPort['findPendingDetail']>;
    };
    cursorRepository: {
        get: MockedFn<SyncCursorRepositoryPort['get']>;
        set: MockedFn<SyncCursorRepositoryPort['set']>;
    };
    backfillUseCase: { execute: Mock<BackfillProjectCallsUseCase['execute']> };
    referenceRepository: {
        isProjectReferenceSynced: MockedFn<ReferenceRepositoryPort['isProjectReferenceSynced']>;
    };
    syncReferenceData: { execute: Mock<SyncReferenceDataUseCase['execute']> };
    detailQueue: { enqueue: MockedFn<CallDetailQueuePort['enqueue']> };
    useCase: SyncProjectCallsUseCase;
}

function createFixture(cursor: Date | null): Fixture {
    const gateway = {
        listCalls: vi.fn<VocalAiGatewayPort['listCalls']>().mockResolvedValue([]),
    };
    const callRepository = {
        saveFromList: vi.fn<CallRepositoryPort['saveFromList']>().mockResolvedValue([]),
        findDetailVersions: vi
            .fn<CallRepositoryPort['findDetailVersions']>()
            .mockResolvedValue(new Map()),
        findPendingDetail: vi.fn<CallRepositoryPort['findPendingDetail']>().mockResolvedValue([]),
    };
    const cursorRepository = {
        get: vi.fn<SyncCursorRepositoryPort['get']>().mockResolvedValue(cursor),
        set: vi.fn<SyncCursorRepositoryPort['set']>().mockResolvedValue(undefined),
    };
    const backfillUseCase = {
        execute: vi.fn<BackfillProjectCallsUseCase['execute']>().mockResolvedValue({
            syncedCallsCount: 0,
        }),
    };
    const referenceRepository = {
        isProjectReferenceSynced: vi
            .fn<ReferenceRepositoryPort['isProjectReferenceSynced']>()
            .mockResolvedValue(true),
    };
    const syncReferenceData = {
        execute: vi
            .fn<SyncReferenceDataUseCase['execute']>()
            .mockResolvedValue({ syncedProjects: [PROJECT_ID], failedProjects: [] }),
    };
    const detailQueue = {
        enqueue: vi.fn<CallDetailQueuePort['enqueue']>().mockResolvedValue(undefined),
    };
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const useCase = new SyncProjectCallsUseCase(
        gateway as unknown as VocalAiGatewayPort,
        callRepository as unknown as CallRepositoryPort,
        cursorRepository,
        backfillUseCase,
        referenceRepository as unknown as ReferenceRepositoryPort,
        syncReferenceData,
        detailQueue,
        createVocalAiSettings({ detailSweepBatch: SWEEP_BATCH }),
        logger,
    );
    return {
        gateway,
        callRepository,
        cursorRepository,
        backfillUseCase,
        referenceRepository,
        syncReferenceData,
        detailQueue,
        useCase,
    };
}

function currentVersion(callId: number): CallDetailVersion {
    const dto = createCardDto(callId);
    return new CallDetailVersion({
        scoredAt: dto.scoredAt,
        rescoredAt: dto.rescoredAt,
        isTranscription: dto.isTranscription,
    });
}

describe('SyncProjectCallsUseCase', () => {
    const lastSyncedAt = new Date('2026-01-01T00:00:00.000Z');
    const now = new Date('2026-01-01T01:00:00.000Z');

    it('delegates to the backfill use case when there is no cursor for the project', async () => {
        const { backfillUseCase, gateway, cursorRepository, useCase } = createFixture(null);
        backfillUseCase.execute.mockResolvedValue({ syncedCallsCount: 42 });

        const result = await useCase.execute(PROJECT_ID, now);

        expect(backfillUseCase.execute).toHaveBeenCalledWith(PROJECT_ID, undefined);
        expect(gateway.listCalls).not.toHaveBeenCalled();
        expect(cursorRepository.set).not.toHaveBeenCalled();
        expect(result).toEqual({ syncedCallsCount: 42 });
    });

    it('queries the call window and the score window separately for the same [lastSyncedAt, now) range', async () => {
        const { gateway, useCase } = createFixture(lastSyncedAt);
        const window = new SyncWindow({ fromAt: lastSyncedAt, toAt: now });

        await useCase.execute(PROJECT_ID, now);

        expect(gateway.listCalls).toHaveBeenCalledTimes(2);
        expect(gateway.listCalls).toHaveBeenNthCalledWith(1, PROJECT_ID, window, 'callWindow');
        expect(gateway.listCalls).toHaveBeenNthCalledWith(2, PROJECT_ID, window, 'scoreWindow');
    });

    it('deduplicates calls returned by both windows by callId before saving', async () => {
        const { gateway, callRepository, useCase } = createFixture(lastSyncedAt);
        gateway.listCalls
            .mockResolvedValueOnce([createCardDto(1), createCardDto(2)])
            .mockResolvedValueOnce([createCardDto(2), createCardDto(3)]);

        const result = await useCase.execute(PROJECT_ID, now);

        expect(callRepository.saveFromList).toHaveBeenCalledTimes(1);
        const savedCallIds = callRepository.saveFromList.mock.calls[0][0]
            .map((call) => call.callId.value)
            .sort((a, b) => a - b);
        expect(savedCallIds).toEqual([1, 2, 3]);
        expect(result.syncedCallsCount).toBe(3);
    });

    it('moves the cursor to now only after saving and enqueuing', async () => {
        const { callRepository, detailQueue, cursorRepository, gateway, useCase } =
            createFixture(lastSyncedAt);
        gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);

        await useCase.execute(PROJECT_ID, now);

        expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, now);
        const setOrder = cursorRepository.set.mock.invocationCallOrder[0];
        expect(setOrder).toBeGreaterThan(callRepository.saveFromList.mock.invocationCallOrder[0]);
        expect(setOrder).toBeGreaterThan(detailQueue.enqueue.mock.invocationCallOrder[0]);
    });

    it('does not move the cursor when listCalls fails', async () => {
        const { gateway, cursorRepository, useCase } = createFixture(lastSyncedAt);
        gateway.listCalls.mockRejectedValueOnce(new Error('vocal-ai down'));

        await expect(useCase.execute(PROJECT_ID, now)).rejects.toThrow('vocal-ai down');

        expect(cursorRepository.set).not.toHaveBeenCalled();
    });

    it('does not move the cursor when saveFromList fails', async () => {
        const { callRepository, cursorRepository, useCase } = createFixture(lastSyncedAt);
        callRepository.saveFromList.mockRejectedValueOnce(new Error('db down'));

        await expect(useCase.execute(PROJECT_ID, now)).rejects.toThrow('db down');

        expect(cursorRepository.set).not.toHaveBeenCalled();
    });

    it('does not move the cursor when some calls failed to save, but still enqueues the saved ones', async () => {
        const { gateway, callRepository, detailQueue, cursorRepository, useCase } =
            createFixture(lastSyncedAt);
        gateway.listCalls.mockResolvedValueOnce([createCardDto(1), createCardDto(2)]);
        callRepository.saveFromList.mockResolvedValueOnce([new CallId(2)]);

        const result = await useCase.execute(PROJECT_ID, now);

        expect(cursorRepository.set).not.toHaveBeenCalled();
        expect(result.syncedCallsCount).toBe(1);
        expect(detailQueue.enqueue).toHaveBeenCalledWith([
            { callId: 1, projectId: PROJECT_ID, version: currentVersion(1) },
        ]);
    });

    it('keeps leaving the cursor unmoved on every cycle while a call keeps failing to persist', async () => {
        const { gateway, callRepository, cursorRepository, useCase } = createFixture(lastSyncedAt);
        gateway.listCalls.mockResolvedValue([createCardDto(1)]);
        callRepository.saveFromList.mockResolvedValue([new CallId(1)]);

        for (let attempt = 0; attempt < 10; attempt += 1) {
            const result = await useCase.execute(PROJECT_ID, now);
            expect(result.syncedCallsCount).toBe(0);
        }

        expect(cursorRepository.set).not.toHaveBeenCalled();
    });

    describe('reference data before the first sync', () => {
        it('syncs reference data of the project when it was never synced', async () => {
            const { referenceRepository, syncReferenceData, callRepository, useCase } =
                createFixture(lastSyncedAt);
            referenceRepository.isProjectReferenceSynced.mockResolvedValue(false);

            await useCase.execute(PROJECT_ID, now);

            expect(syncReferenceData.execute).toHaveBeenCalledWith([PROJECT_ID]);
            expect(syncReferenceData.execute.mock.invocationCallOrder[0]).toBeLessThan(
                callRepository.saveFromList.mock.invocationCallOrder[0] ?? Infinity,
            );
        });

        it('syncs reference data before delegating to the backfill', async () => {
            const { referenceRepository, syncReferenceData, backfillUseCase, useCase } =
                createFixture(null);
            referenceRepository.isProjectReferenceSynced.mockResolvedValue(false);

            await useCase.execute(PROJECT_ID, now);

            expect(syncReferenceData.execute.mock.invocationCallOrder[0]).toBeLessThan(
                backfillUseCase.execute.mock.invocationCallOrder[0],
            );
        });

        it('does not sync reference data when the project already has it', async () => {
            const { syncReferenceData, useCase } = createFixture(lastSyncedAt);

            await useCase.execute(PROJECT_ID, now);

            expect(syncReferenceData.execute).not.toHaveBeenCalled();
        });

        it('continues the call sync when the reference sync throws', async () => {
            const { referenceRepository, syncReferenceData, cursorRepository, useCase } =
                createFixture(lastSyncedAt);
            referenceRepository.isProjectReferenceSynced.mockResolvedValue(false);
            syncReferenceData.execute.mockRejectedValue(new Error('reference down'));

            await useCase.execute(PROJECT_ID, now);

            expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, now);
        });

        it('continues the call sync when the reference sync reports a failed project', async () => {
            const { referenceRepository, syncReferenceData, cursorRepository, useCase } =
                createFixture(lastSyncedAt);
            referenceRepository.isProjectReferenceSynced.mockResolvedValue(false);
            syncReferenceData.execute.mockResolvedValue({
                syncedProjects: [],
                failedProjects: [PROJECT_ID],
            });

            await useCase.execute(PROJECT_ID, now);

            expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, now);
        });
    });

    describe('call detail enqueue', () => {
        it('enqueues detail for new calls (no stored version) with the current version', async () => {
            const { gateway, detailQueue, useCase } = createFixture(lastSyncedAt);
            gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);

            const result = await useCase.execute(PROJECT_ID, now);

            expect(detailQueue.enqueue).toHaveBeenCalledWith([
                { callId: 1, projectId: PROJECT_ID, version: currentVersion(1) },
            ]);
            expect(result.enqueuedDetails).toBe(1);
        });

        it('enqueues detail for calls whose stored version differs (rescored)', async () => {
            const { gateway, callRepository, detailQueue, useCase } = createFixture(lastSyncedAt);
            gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);
            callRepository.findDetailVersions.mockResolvedValue(
                new Map([
                    [
                        1,
                        new CallDetailVersion({
                            scoredAt: new Date('2025-12-31T00:00:00.000Z'),
                            rescoredAt: null,
                            isTranscription: true,
                        }),
                    ],
                ]),
            );

            await useCase.execute(PROJECT_ID, now);

            expect(detailQueue.enqueue).toHaveBeenCalledTimes(1);
        });

        it('does not enqueue calls whose detail is up to date', async () => {
            const { gateway, callRepository, detailQueue, useCase } = createFixture(lastSyncedAt);
            gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);
            callRepository.findDetailVersions.mockResolvedValue(new Map([[1, currentVersion(1)]]));

            const result = await useCase.execute(PROJECT_ID, now);

            expect(detailQueue.enqueue).not.toHaveBeenCalled();
            expect(result.enqueuedDetails).toBe(0);
        });

        it('adds the sweep of pending calls, without duplicating calls already enqueued', async () => {
            const { gateway, callRepository, detailQueue, useCase } = createFixture(lastSyncedAt);
            gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);
            callRepository.findPendingDetail.mockResolvedValue([
                { callId: 1, version: currentVersion(1) },
                { callId: 9, version: currentVersion(9) },
            ]);

            const result = await useCase.execute(PROJECT_ID, now);

            expect(callRepository.findPendingDetail).toHaveBeenCalledWith(PROJECT_ID, SWEEP_BATCH);
            expect(detailQueue.enqueue).toHaveBeenCalledWith([
                { callId: 1, projectId: PROJECT_ID, version: currentVersion(1) },
                { callId: 9, projectId: PROJECT_ID, version: currentVersion(9) },
            ]);
            expect(result.enqueuedDetails).toBe(2);
        });

        it('does not advance the cursor when enqueue fails', async () => {
            const { gateway, detailQueue, cursorRepository, useCase } = createFixture(lastSyncedAt);
            gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);
            detailQueue.enqueue.mockRejectedValueOnce(new Error('redis down'));

            await expect(useCase.execute(PROJECT_ID, now)).rejects.toThrow('redis down');

            expect(cursorRepository.set).not.toHaveBeenCalled();
        });
    });
});
