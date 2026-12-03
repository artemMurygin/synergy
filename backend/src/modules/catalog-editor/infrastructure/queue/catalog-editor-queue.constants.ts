import type { RequestIds } from '../../../../shared/context/request-id';
import type { ImpactEntity } from '../../domain/ports/catalog-editor-query.port';

export const CATALOG_EDITOR_QUEUE_NAME = 'catalog-editor';

export const CATALOG_EDITOR_JOB_NAMES = {
    REFRESH_EMBEDDINGS: 'refresh-embeddings',
    REBUILD_DOCUMENTS: 'rebuild-documents',
} as const;

/** Постоянный jobId: правки подряд сливаются в один расчёт (D8). */
export const REFRESH_EMBEDDINGS_JOB_ID = 'refresh-embeddings';

export const rebuildJobId = (entityType: ImpactEntity, entityId: string): string =>
    `rebuild:${entityType}:${entityId}`;

export interface RefreshEmbeddingsJobData {
    readonly requestIds?: RequestIds;
}

export interface RebuildDocumentsJobData {
    readonly entityType: ImpactEntity;
    readonly entityId: string;
    readonly requestIds?: RequestIds;
}

/** Узкие представления use case'ов, которые вызывает воркер. */
export interface CatalogEmbeddingsRefreshing {
    execute(input: { model: string }): Promise<unknown>;
}
export interface CatalogDocumentsRebuilding {
    execute(input: { entityType: ImpactEntity; entityId: string }): Promise<unknown>;
}
export const CATALOG_EMBEDDINGS_REFRESHING = Symbol('CATALOG_EMBEDDINGS_REFRESHING');
export const CATALOG_DOCUMENTS_REBUILDING = Symbol('CATALOG_DOCUMENTS_REBUILDING');
/** `true`, если задан `OPENROUTER_API_KEY`: без ключа эмбеддинги не ставятся (D8). */
export const CATALOG_EDITOR_EMBEDDINGS_ENABLED = Symbol('CATALOG_EDITOR_EMBEDDINGS_ENABLED');
