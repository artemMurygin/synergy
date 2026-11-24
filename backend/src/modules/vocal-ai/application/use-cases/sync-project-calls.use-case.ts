import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Call } from '../../domain/entities/call.entity';
import {
    type CallDetailQueueItem,
    CallDetailQueuePort,
} from '../../domain/ports/call-detail-queue.port';
import { CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { ReferenceRepositoryPort } from '../../domain/ports/reference-repository.port';
import { SyncCursorRepositoryPort } from '../../domain/ports/sync-cursor-repository.port';
import { VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import { toCall } from '../mappers/call-summary-dto.mapper';
import { collectDetailItems } from '../services/collect-detail-items';
import { BackfillProjectCallsUseCase } from './backfill-project-calls.use-case';
import { SyncReferenceDataUseCase } from './sync-reference-data.use-case';

export const VOCAL_AI_DETAIL_SWEEP_BATCH = Symbol('VOCAL_AI_DETAIL_SWEEP_BATCH');

export interface SyncResult {
    syncedCallsCount: number;
    enqueuedDetails?: number;
}

type BackfillCallsExecutor = Pick<BackfillProjectCallsUseCase, 'execute'>;
type ReferenceDataSyncer = Pick<SyncReferenceDataUseCase, 'execute'>;

@Injectable()
export class SyncProjectCallsUseCase {
    constructor(
        private readonly vocalAiGateway: VocalAiGatewayPort,
        private readonly callRepository: CallRepositoryPort,
        private readonly cursorRepository: SyncCursorRepositoryPort,
        @Inject(BackfillProjectCallsUseCase)
        private readonly backfillUseCase: BackfillCallsExecutor,
        private readonly referenceRepository: ReferenceRepositoryPort,
        @Inject(SyncReferenceDataUseCase)
        private readonly syncReferenceData: ReferenceDataSyncer,
        private readonly detailQueue: CallDetailQueuePort,
        @Inject(VOCAL_AI_DETAIL_SWEEP_BATCH) private readonly sweepBatch: number,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SyncProjectCallsUseCase.name);
    }

    async execute(projectId: string, now: Date, signal?: AbortSignal): Promise<SyncResult> {
        await this.ensureReferenceData(projectId);

        const lastSyncedAt = await this.cursorRepository.get(projectId);
        if (lastSyncedAt === null) {
            return this.backfillUseCase.execute(projectId, signal);
        }

        const window = new SyncWindow({ fromAt: lastSyncedAt, toAt: now });
        const [callWindowDtos, scoreWindowDtos] = await Promise.all([
            this.vocalAiGateway.listCalls(projectId, window, 'callWindow'),
            this.vocalAiGateway.listCalls(projectId, window, 'scoreWindow'),
        ]);

        const calls = deduplicateByCallId([...callWindowDtos, ...scoreWindowDtos].map(toCall));
        const failedCallIds = await this.callRepository.saveFromList(calls);
        const failedValues = new Set(failedCallIds.map((callId) => callId.value));
        const savedCalls = calls.filter((call) => !failedValues.has(call.callId.value));
        const syncedCallsCount = savedCalls.length;

        const enqueuedDetails = await this.enqueueDetails(projectId, savedCalls);

        if (failedCallIds.length > 0) {
            this.logger.warn(
                { projectId, failedCallIds: failedCallIds.map((callId) => callId.value) },
                'Project incremental sync left calls unsaved, cursor not advanced',
            );
            return { syncedCallsCount, enqueuedDetails };
        }

        await this.cursorRepository.set(projectId, now);
        this.logger.info(
            { projectId, syncedCallsCount, enqueuedDetails },
            'Project incremental sync completed',
        );
        return { syncedCallsCount, enqueuedDetails };
    }

    /** Reference data failures are logged and never block the call sync (old data stays). */
    private async ensureReferenceData(projectId: string): Promise<void> {
        try {
            if (await this.referenceRepository.isProjectReferenceSynced(projectId)) {
                return;
            }
            const result = await this.syncReferenceData.execute([projectId]);
            if (result.failedProjects.length > 0) {
                this.logger.warn({ projectId }, 'Project reference data sync failed');
            }
        } catch (error) {
            this.logger.warn(
                { projectId, error: error instanceof Error ? error.message : 'unknown' },
                'Project reference data sync failed, continuing with call sync',
            );
        }
    }

    /** Detail of new/changed saved calls plus a sweep of calls that still lack a current detail. */
    private async enqueueDetails(projectId: string, savedCalls: readonly Call[]): Promise<number> {
        const items = new Map<number, CallDetailQueueItem>();
        for (const item of await collectDetailItems(this.callRepository, savedCalls)) {
            items.set(item.callId, item);
        }
        const pending = await this.callRepository.findPendingDetail(
            projectId,
            this.sweepBatch,
        );
        for (const { callId, version } of pending) {
            if (!items.has(callId)) {
                items.set(callId, { callId, projectId, version });
            }
        }
        if (items.size > 0) {
            await this.detailQueue.enqueue([...items.values()]);
        }
        return items.size;
    }
}

function deduplicateByCallId(calls: readonly Call[]): Call[] {
    const lastByCallId = new Map<number, Call>();
    for (const call of calls) {
        lastByCallId.set(call.callId.value, call);
    }
    return [...lastByCallId.values()];
}
