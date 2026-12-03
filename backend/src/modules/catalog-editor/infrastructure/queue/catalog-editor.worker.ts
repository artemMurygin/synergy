import { Processor } from '@nestjs/bullmq';
import { Inject } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { RequestContext } from '../../../../shared/context/request-context';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { PRICE_POLICY_RAG_CONFIG } from '../../../price-policy-rag/price-policy-rag.config';
import { CATALOG_EDITOR_CONFIG } from '../../catalog-editor.config';
import { DICTIONARY_KINDS } from '../../domain/dictionary-entry';
import {
    CATALOG_DOCUMENTS_REBUILDING,
    CATALOG_EDITOR_JOB_NAMES,
    CATALOG_EDITOR_QUEUE_NAME,
    CATALOG_EMBEDDINGS_REFRESHING,
    type CatalogDocumentsRebuilding,
    type CatalogEmbeddingsRefreshing,
} from './catalog-editor-queue.constants';

const requestIdsSchema = z.object({ requestId: z.string(), correlationId: z.string() }).optional();

const refreshSchema = z.object({ requestIds: requestIdsSchema });
const rebuildSchema = z.object({
    entityType: z.enum([...DICTIONARY_KINDS, 'organisation']),
    entityId: z.string().min(1),
    requestIds: requestIdsSchema,
});

@Processor(CATALOG_EDITOR_QUEUE_NAME, { concurrency: CATALOG_EDITOR_CONFIG.base.concurrency })
export class CatalogEditorWorker extends GracefulWorkerHost {
    constructor(
        @Inject(CATALOG_EMBEDDINGS_REFRESHING)
        private readonly refreshEmbeddings: CatalogEmbeddingsRefreshing,
        @Inject(CATALOG_DOCUMENTS_REBUILDING)
        private readonly rebuildDocuments: CatalogDocumentsRebuilding,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(CatalogEditorWorker.name);
    }

    async process(job: Job): Promise<unknown> {
        switch (job.name) {
            case CATALOG_EDITOR_JOB_NAMES.REFRESH_EMBEDDINGS: {
                const { requestIds } = this.parse(refreshSchema, job);
                return this.within(requestIds, () =>
                    this.refreshEmbeddings.execute({
                        model: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                    }),
                );
            }
            case CATALOG_EDITOR_JOB_NAMES.REBUILD_DOCUMENTS: {
                const { entityType, entityId, requestIds } = this.parse(rebuildSchema, job);
                return this.within(requestIds, () =>
                    this.rebuildDocuments.execute({ entityType, entityId }),
                );
            }
            default:
                this.logger.error({ jobId: job.id, name: job.name }, 'Неизвестная задача каталога');
                throw new UnrecoverableError(`Unknown catalog editor job: ${job.name}`);
        }
    }

    private parse<T>(schema: z.ZodType<T>, job: Job): T {
        const parsed = schema.safeParse(job.data);
        if (!parsed.success) {
            this.logger.error({ jobId: job.id, name: job.name }, 'Неверные данные задачи каталога');
            throw new UnrecoverableError('Invalid catalog editor job payload');
        }
        return parsed.data;
    }

    private async within(
        requestIds: { requestId: string; correlationId: string } | undefined,
        run: () => Promise<unknown>,
    ): Promise<unknown> {
        await (requestIds === undefined ? run() : RequestContext.run(requestIds, run));
        return undefined;
    }
}
