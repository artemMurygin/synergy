import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CallDetailQueuePort } from '../../domain/ports/call-detail-queue.port';
import { CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { SyncCursorRepositoryPort } from '../../domain/ports/sync-cursor-repository.port';
import { VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import type { CallId } from '../../domain/value-objects/call-id.value-object';
import { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import { toCall } from '../mappers/call-summary-dto.mapper';
import { collectDetailItems } from '../services/collect-detail-items';

export const BACKFILL_PAGE_WINDOW_MS = Symbol('BACKFILL_PAGE_WINDOW_MS');
export const BACKFILL_FROM_AT = Symbol('BACKFILL_FROM_AT');

const BACKFILL_PAGE_DELAY_MS = 1000;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener(
            'abort',
            () => {
                clearTimeout(timer);
                resolve();
            },
            { once: true },
        );
    });
}

export interface BackfillResult {
    syncedCallsCount: number;
    enqueuedDetails?: number;
}

@Injectable()
export class BackfillProjectCallsUseCase {
    constructor(
        private readonly vocalAiGateway: VocalAiGatewayPort,
        private readonly callRepository: CallRepositoryPort,
        private readonly cursorRepository: SyncCursorRepositoryPort,
        private readonly detailQueue: CallDetailQueuePort,
        @Inject(BACKFILL_PAGE_WINDOW_MS) private readonly pageWindowMs: number,
        @Inject(BACKFILL_FROM_AT) private readonly backfillFromAt: Date,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(BackfillProjectCallsUseCase.name);
    }

    /**
     * Advances the cursor to the end of each page right after that page is saved and its detail jobs are enqueued, instead of
     * once at the very end: a failure partway through leaves the cursor at the last completed
     * page, so the next cycle resumes as a normal incremental sync from there instead of
     * restarting the whole history from the epoch.
     */
    async execute(projectId: string, signal?: AbortSignal): Promise<BackfillResult> {
        const now = new Date();
        let syncedCallsCount = 0;
        let enqueuedDetails = 0;
        let pageFromAt = this.backfillFromAt;

        while (pageFromAt.getTime() < now.getTime()) {
            if (signal?.aborted === true) {
                this.logger.info(
                    { projectId, syncedCallsCount, enqueuedDetails },
                    'Project backfill interrupted by shutdown, resuming next cycle',
                );
                return { syncedCallsCount, enqueuedDetails };
            }
            const pageToAt = new Date(
                Math.min(pageFromAt.getTime() + this.pageWindowMs, now.getTime()),
            );
            const window = new SyncWindow({ fromAt: pageFromAt, toAt: pageToAt });
            const pageDtos = await this.vocalAiGateway.listCalls(projectId, window, 'callWindow');

            let failedCallIds: readonly CallId[] = [];
            if (pageDtos.length > 0) {
                const calls = pageDtos.map(toCall);
                failedCallIds = await this.callRepository.saveFromList(calls);
                const failedValues = new Set(failedCallIds.map((callId) => callId.value));
                const savedCalls = calls.filter((call) => !failedValues.has(call.callId.value));
                syncedCallsCount += savedCalls.length;

                const items = await collectDetailItems(this.callRepository, savedCalls);
                if (items.length > 0) {
                    await this.detailQueue.enqueue(items);
                    enqueuedDetails += items.length;
                }
            }

            if (failedCallIds.length > 0) {
                this.logger.warn(
                    {
                        projectId,
                        failedCallIds: failedCallIds.map((callId) => callId.value),
                    },
                    'Backfill page left calls unsaved, stopping so it is retried next cycle',
                );
                break;
            }

            await this.cursorRepository.set(projectId, pageToAt);
            pageFromAt = pageToAt;

            if (pageFromAt.getTime() < now.getTime()) {
                await delay(BACKFILL_PAGE_DELAY_MS, signal);
            }
        }

        this.logger.info(
            { projectId, syncedCallsCount, enqueuedDetails },
            'Project backfill completed',
        );
        return { syncedCallsCount, enqueuedDetails };
    }
}
