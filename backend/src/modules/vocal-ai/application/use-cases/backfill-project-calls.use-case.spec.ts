import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { PinoLogger } from 'nestjs-pino';
import { type CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { type SyncCursorRepositoryPort } from '../../domain/ports/sync-cursor-repository.port';
import { type CallDetailQueuePort } from '../../domain/ports/call-detail-queue.port';
import { type VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { createCardDto } from '../test-support/call-card-dto';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import type { BackfillResult } from './backfill-project-calls.use-case';
import { BackfillProjectCallsUseCase } from './backfill-project-calls.use-case';

type MockedFn<T extends (...args: never[]) => unknown> = Mock<T>;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const PROJECT_ID = 'project-1';

async function executeFlushingTimers(
    useCase: BackfillProjectCallsUseCase,
    projectId: string,
): Promise<BackfillResult> {
    const resultPromise = useCase.execute(projectId);
    resultPromise.catch(() => {
        // Предотвращает предупреждение Vitest об unhandled rejection, пока flush'ятся фейковые таймеры;
        // реальный reject всё равно долетает до вызывающего кода через `return resultPromise`.
    });
    await vi.runAllTimersAsync();
    return resultPromise;
}

interface Fixture {
    gateway: { listCalls: MockedFn<VocalAiGatewayPort['listCalls']> };
    callRepository: {
        saveFromList: MockedFn<CallRepositoryPort['saveFromList']>;
        findDetailVersions: MockedFn<CallRepositoryPort['findDetailVersions']>;
    };
    detailQueue: { enqueue: MockedFn<CallDetailQueuePort['enqueue']> };
    cursorRepository: {
        get: MockedFn<SyncCursorRepositoryPort['get']>;
        set: MockedFn<SyncCursorRepositoryPort['set']>;
    };
    useCase: BackfillProjectCallsUseCase;
}

function createFixture(backfillFromAt: Date = new Date(0)): Fixture {
    const gateway = {
        listCalls: vi.fn<VocalAiGatewayPort['listCalls']>().mockResolvedValue([]),
    };
    const callRepository = {
        saveFromList: vi.fn<CallRepositoryPort['saveFromList']>().mockResolvedValue([]),
        findDetailVersions: vi
            .fn<CallRepositoryPort['findDetailVersions']>()
            .mockResolvedValue(new Map()),
    };
    const detailQueue = {
        enqueue: vi.fn<CallDetailQueuePort['enqueue']>().mockResolvedValue(undefined),
    };
    const cursorRepository = {
        get: vi.fn<SyncCursorRepositoryPort['get']>().mockResolvedValue(null),
        set: vi.fn<SyncCursorRepositoryPort['set']>().mockResolvedValue(undefined),
    };
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const useCase = new BackfillProjectCallsUseCase(
        gateway as unknown as VocalAiGatewayPort,
        callRepository as unknown as CallRepositoryPort,
        cursorRepository,
        detailQueue,
        ONE_DAY_MS,
        backfillFromAt,
        logger,
    );
    return { gateway, callRepository, cursorRepository, detailQueue, useCase };
}

describe('BackfillProjectCallsUseCase', () => {
    const now = new Date(3 * ONE_DAY_MS);

    it('pages through the full history from the epoch to now using the configured page window', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, useCase } = createFixture();

        await executeFlushingTimers(useCase, PROJECT_ID);

        expect(gateway.listCalls).toHaveBeenCalledTimes(3);
        expect(gateway.listCalls).toHaveBeenNthCalledWith(
            1,
            PROJECT_ID,
            new SyncWindow({ fromAt: new Date(0), toAt: new Date(ONE_DAY_MS) }),
            'callWindow',
        );
        expect(gateway.listCalls).toHaveBeenNthCalledWith(
            2,
            PROJECT_ID,
            new SyncWindow({ fromAt: new Date(ONE_DAY_MS), toAt: new Date(2 * ONE_DAY_MS) }),
            'callWindow',
        );
        expect(gateway.listCalls).toHaveBeenNthCalledWith(
            3,
            PROJECT_ID,
            new SyncWindow({ fromAt: new Date(2 * ONE_DAY_MS), toAt: now }),
            'callWindow',
        );
        vi.useRealTimers();
    });

    it('stops between pages on shutdown abort, leaving the cursor at the last completed page', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, cursorRepository, useCase } = createFixture();
        const shutdown = new AbortController();
        cursorRepository.set.mockImplementation(() => {
            shutdown.abort();
            return Promise.resolve();
        });

        const resultPromise = useCase.execute(PROJECT_ID, shutdown.signal);
        await vi.runAllTimersAsync();
        await resultPromise;

        expect(gateway.listCalls).toHaveBeenCalledTimes(1);
        expect(cursorRepository.set).toHaveBeenCalledOnce();
        expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, new Date(ONE_DAY_MS));
        vi.useRealTimers();
    });

    it('does not fetch any page when shutdown was already requested', async () => {
        const { gateway, cursorRepository, useCase } = createFixture();
        const shutdown = new AbortController();
        shutdown.abort();

        const result = await useCase.execute(PROJECT_ID, shutdown.signal);

        expect(result).toEqual({ syncedCallsCount: 0, enqueuedDetails: 0 });
        expect(gateway.listCalls).not.toHaveBeenCalled();
        expect(cursorRepository.set).not.toHaveBeenCalled();
    });

    it('pages from the configured backfill start date instead of the epoch', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const backfillFromAt = new Date(ONE_DAY_MS);
        const { gateway, useCase } = createFixture(backfillFromAt);

        await executeFlushingTimers(useCase, PROJECT_ID);

        expect(gateway.listCalls).toHaveBeenCalledTimes(2);
        expect(gateway.listCalls).toHaveBeenNthCalledWith(
            1,
            PROJECT_ID,
            new SyncWindow({ fromAt: backfillFromAt, toAt: new Date(2 * ONE_DAY_MS) }),
            'callWindow',
        );
        expect(gateway.listCalls).toHaveBeenNthCalledWith(
            2,
            PROJECT_ID,
            new SyncWindow({ fromAt: new Date(2 * ONE_DAY_MS), toAt: now }),
            'callWindow',
        );
        vi.useRealTimers();
    });

    it('saves each non-empty page as it is fetched', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, callRepository, useCase } = createFixture();
        gateway.listCalls
            .mockResolvedValueOnce([createCardDto(1)])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([createCardDto(2)]);

        const result = await executeFlushingTimers(useCase, PROJECT_ID);

        expect(callRepository.saveFromList).toHaveBeenCalledTimes(2);
        expect(
            callRepository.saveFromList.mock.calls[0][0].map((call) => call.callId.value),
        ).toEqual([1]);
        expect(
            callRepository.saveFromList.mock.calls[1][0].map((call) => call.callId.value),
        ).toEqual([2]);
        expect(result.syncedCallsCount).toBe(2);
        vi.useRealTimers();
    });

    it('advances the cursor to the end of each page right after it is saved', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, callRepository, cursorRepository, useCase } = createFixture();
        gateway.listCalls.mockResolvedValue([createCardDto(1)]);

        await executeFlushingTimers(useCase, PROJECT_ID);

        expect(cursorRepository.set).toHaveBeenCalledTimes(3);
        expect(cursorRepository.set).toHaveBeenNthCalledWith(1, PROJECT_ID, new Date(ONE_DAY_MS));
        expect(cursorRepository.set).toHaveBeenNthCalledWith(
            2,
            PROJECT_ID,
            new Date(2 * ONE_DAY_MS),
        );
        expect(cursorRepository.set).toHaveBeenNthCalledWith(3, PROJECT_ID, now);
        expect(cursorRepository.set.mock.invocationCallOrder[0]).toBeGreaterThan(
            callRepository.saveFromList.mock.invocationCallOrder[0],
        );
        vi.useRealTimers();
    });

    it('leaves the cursor at the last completed page when a later page fetch fails, so the next cycle can resume', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, cursorRepository, useCase } = createFixture();
        gateway.listCalls
            .mockResolvedValueOnce([createCardDto(1)])
            .mockRejectedValueOnce(new Error('vocal-ai down'));

        await expect(executeFlushingTimers(useCase, PROJECT_ID)).rejects.toThrow('vocal-ai down');

        expect(cursorRepository.set).toHaveBeenCalledTimes(1);
        expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, new Date(ONE_DAY_MS));
        vi.useRealTimers();
    });

    it('leaves the cursor at the last completed page when saving a later page fails, so the next cycle can resume', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, callRepository, cursorRepository, useCase } = createFixture();
        gateway.listCalls.mockResolvedValue([createCardDto(1)]);
        callRepository.saveFromList
            .mockResolvedValueOnce([])
            .mockRejectedValueOnce(new Error('db down'));

        await expect(executeFlushingTimers(useCase, PROJECT_ID)).rejects.toThrow('db down');

        expect(cursorRepository.set).toHaveBeenCalledTimes(1);
        expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, new Date(ONE_DAY_MS));
        vi.useRealTimers();
    });

    it('stops paging and leaves the cursor at the last completed page when a page partially fails to persist, so it is retried next cycle', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, callRepository, cursorRepository, useCase } = createFixture();
        gateway.listCalls
            .mockResolvedValueOnce([createCardDto(1)])
            .mockResolvedValueOnce([createCardDto(2), createCardDto(3)]);
        callRepository.saveFromList
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([new CallId(3)]);

        const result = await executeFlushingTimers(useCase, PROJECT_ID);

        expect(cursorRepository.set).toHaveBeenCalledTimes(1);
        expect(cursorRepository.set).toHaveBeenCalledWith(PROJECT_ID, new Date(ONE_DAY_MS));
        expect(result.syncedCallsCount).toBe(2);
        vi.useRealTimers();
    });

    it('keeps leaving the cursor unmoved on every cycle while the first page keeps failing to persist', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const { gateway, callRepository, cursorRepository, useCase } = createFixture();
        gateway.listCalls.mockResolvedValue([createCardDto(1)]);
        callRepository.saveFromList.mockResolvedValue([new CallId(1)]);

        for (let cycle = 0; cycle < 10; cycle += 1) {
            const result = await executeFlushingTimers(useCase, PROJECT_ID);
            expect(result.syncedCallsCount).toBe(0);
        }

        expect(cursorRepository.set).not.toHaveBeenCalled();
        vi.useRealTimers();
    });

    it('enqueues detail of every saved call of a page with the current version', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(ONE_DAY_MS));
        const { gateway, detailQueue, useCase } = createFixture();
        gateway.listCalls.mockResolvedValueOnce([createCardDto(1), createCardDto(2)]);

        const result = await executeFlushingTimers(useCase, PROJECT_ID);

        const version = new CallDetailVersion({
            scoredAt: createCardDto(1).scoredAt,
            rescoredAt: null,
            isTranscription: true,
        });
        expect(detailQueue.enqueue).toHaveBeenCalledWith([
            { callId: 1, projectId: PROJECT_ID, version },
            { callId: 2, projectId: PROJECT_ID, version },
        ]);
        expect(result.enqueuedDetails).toBe(2);
        vi.useRealTimers();
    });

    it('does not enqueue calls that failed to save or whose detail is current, so a repeated backfill adds no jobs', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(ONE_DAY_MS));
        const { gateway, callRepository, detailQueue, useCase } = createFixture();
        const version = new CallDetailVersion({
            scoredAt: createCardDto(1).scoredAt,
            rescoredAt: null,
            isTranscription: true,
        });
        gateway.listCalls.mockResolvedValueOnce([
            createCardDto(1),
            createCardDto(2),
            createCardDto(3),
        ]);
        callRepository.saveFromList.mockResolvedValueOnce([new CallId(3)]);
        callRepository.findDetailVersions.mockResolvedValue(new Map([[1, version]]));

        await executeFlushingTimers(useCase, PROJECT_ID);

        expect(callRepository.findDetailVersions).toHaveBeenCalledWith([1, 2]);
        expect(detailQueue.enqueue).toHaveBeenCalledWith([
            { callId: 2, projectId: PROJECT_ID, version },
        ]);
        vi.useRealTimers();
    });

    it('does not enqueue anything for an empty page', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(ONE_DAY_MS));
        const { detailQueue, useCase } = createFixture();

        await executeFlushingTimers(useCase, PROJECT_ID);

        expect(detailQueue.enqueue).not.toHaveBeenCalled();
        vi.useRealTimers();
    });

    it('does not advance the cursor when enqueue fails', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(ONE_DAY_MS));
        const { gateway, detailQueue, cursorRepository, useCase } = createFixture();
        gateway.listCalls.mockResolvedValueOnce([createCardDto(1)]);
        detailQueue.enqueue.mockRejectedValueOnce(new Error('redis down'));

        await expect(executeFlushingTimers(useCase, PROJECT_ID)).rejects.toThrow('redis down');

        expect(cursorRepository.set).not.toHaveBeenCalled();
        vi.useRealTimers();
    });
});
