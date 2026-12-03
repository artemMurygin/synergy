import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { JobsOptions, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { RequestContext } from '../../../../shared/context/request-context';
import { CATALOG_EDITOR_CONFIG } from '../../catalog-editor.config';
import type { ImpactEntity } from '../../domain/ports/catalog-editor-query.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import {
    CATALOG_EDITOR_EMBEDDINGS_ENABLED,
    CATALOG_EDITOR_JOB_NAMES,
    CATALOG_EDITOR_QUEUE_NAME,
    REFRESH_EMBEDDINGS_JOB_ID,
    rebuildJobId,
    type RebuildDocumentsJobData,
    type RefreshEmbeddingsJobData,
} from './catalog-editor-queue.constants';

@Injectable()
export class CatalogEditorQueue extends CatalogEditorQueuePort {
    constructor(
        @InjectQueue(CATALOG_EDITOR_QUEUE_NAME) private readonly queue: Queue,
        @Inject(CATALOG_EDITOR_EMBEDDINGS_ENABLED) private readonly embeddingsEnabled: boolean,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(CatalogEditorQueue.name);
    }

    async enqueueEmbeddings(): Promise<void> {
        if (!this.embeddingsEnabled) {
            this.logger.warn(
                'OPENROUTER_API_KEY не задан: расчёт эмбеддингов каталога не поставлен',
            );
            return;
        }
        const config = CATALOG_EDITOR_CONFIG.base;
        const data: RefreshEmbeddingsJobData = { requestIds: RequestContext.getIds() };
        await this.addDeduplicated(
            CATALOG_EDITOR_JOB_NAMES.REFRESH_EMBEDDINGS,
            data,
            REFRESH_EMBEDDINGS_JOB_ID,
            {
                delay: config.embeddingsDelayMs,
                attempts: config.embeddingsAttempts,
                backoff: { type: 'exponential', delay: config.embeddingsBackoffMs },
                removeOnComplete: true,
                removeOnFail: 100,
            },
        );
    }

    async enqueueRebuild(entityType: ImpactEntity, entityId: string): Promise<void> {
        const config = CATALOG_EDITOR_CONFIG.base;
        const data: RebuildDocumentsJobData = {
            entityType,
            entityId,
            requestIds: RequestContext.getIds(),
        };
        await this.addDeduplicated(
            CATALOG_EDITOR_JOB_NAMES.REBUILD_DOCUMENTS,
            data,
            rebuildJobId(entityType, entityId),
            {
                attempts: config.rebuildAttempts,
                backoff: { type: 'exponential', delay: config.rebuildBackoffMs },
                removeOnComplete: true,
                removeOnFail: 100,
            },
        );
    }

    /**
     * Слияние правок по jobId без потерь: BullMQ молча отбрасывает `add` с id, который есть в любом
     * состоянии. Поэтому завершённую и упавшую задачу снимаем, а если задача сейчас выполняется
     * (она могла уже прочитать данные), ставим следующую под соседним id. Ждущая запуска задача
     * подхватит свежие данные сама, ещё одна не нужна.
     */
    private async addDeduplicated(
        name: string,
        data: object,
        baseJobId: string,
        options: JobsOptions,
    ): Promise<void> {
        const jobId = await this.freeJobId(baseJobId);
        if (jobId === null) return;
        await this.queue.add(name, data, { ...options, jobId });
    }

    private async freeJobId(baseJobId: string): Promise<string | null> {
        const state = await this.settledOrState(baseJobId);
        if (state === 'free') return baseJobId;
        if (state !== 'active') return null;
        const nextJobId = `${baseJobId}:next`;
        return (await this.settledOrState(nextJobId)) === 'free' ? nextJobId : null;
    }

    /** `free` - id свободен (задачи нет или она завершена/упала и снята); иначе состояние задачи. */
    private async settledOrState(jobId: string): Promise<string> {
        const job = await this.queue.getJob(jobId);
        if (job === undefined) return 'free';
        const state = await job.getState();
        if (state === 'completed' || state === 'failed' || state === 'unknown') {
            await job.remove();
            return 'free';
        }
        return state;
    }
}
