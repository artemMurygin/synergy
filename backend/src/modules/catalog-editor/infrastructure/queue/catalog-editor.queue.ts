import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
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
        await this.queue.add(CATALOG_EDITOR_JOB_NAMES.REFRESH_EMBEDDINGS, data, {
            jobId: REFRESH_EMBEDDINGS_JOB_ID,
            delay: config.embeddingsDelayMs,
            attempts: config.embeddingsAttempts,
            backoff: { type: 'exponential', delay: config.embeddingsBackoffMs },
            removeOnComplete: true,
            removeOnFail: 100,
        });
    }

    async enqueueRebuild(entityType: ImpactEntity, entityId: string): Promise<void> {
        const config = CATALOG_EDITOR_CONFIG.base;
        const data: RebuildDocumentsJobData = {
            entityType,
            entityId,
            requestIds: RequestContext.getIds(),
        };
        await this.queue.add(CATALOG_EDITOR_JOB_NAMES.REBUILD_DOCUMENTS, data, {
            jobId: rebuildJobId(entityType, entityId),
            attempts: config.rebuildAttempts,
            backoff: { type: 'exponential', delay: config.rebuildBackoffMs },
            removeOnComplete: true,
            removeOnFail: 100,
        });
    }
}
