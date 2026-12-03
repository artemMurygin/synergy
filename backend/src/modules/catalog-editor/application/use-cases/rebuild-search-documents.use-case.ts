import { buildSearchDocuments } from '../../../price-policy-rag/domain/search-document';
import { CATALOG_EDITOR_CONFIG } from '../../catalog-editor.config';
import {
    type CatalogEditorQueryPort,
    type ImpactEntity,
} from '../../domain/ports/catalog-editor-query.port';
import { type CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import { type CatalogEditorStorePort } from '../../domain/ports/catalog-editor-store.port';

export interface RebuildSearchDocumentsInput {
    readonly entityType: ImpactEntity;
    readonly entityId: string;
}

export interface RebuildSearchDocumentsResult {
    /** Сколько документов записано. */
    readonly rebuilt: number;
    /** У скольких изменился хеш содержимого (эмбеддинг сброшен). */
    readonly changed: number;
}

/**
 * Массовая пересборка документов записей, ссылающихся на сущность (D13): партии по
 * `rebuildBatchSize`, каждая партия - отдельная транзакция со свежими справочниками.
 * Сбой партии прерывает задачу; уже зафиксированные партии остаются, повтор идемпотентен.
 */
export class RebuildSearchDocumentsUseCase {
    constructor(
        private readonly store: CatalogEditorStorePort,
        private readonly query: CatalogEditorQueryPort,
        private readonly queue: CatalogEditorQueuePort,
        private readonly batchSize: number = CATALOG_EDITOR_CONFIG.base.rebuildBatchSize,
    ) {}

    async execute(input: RebuildSearchDocumentsInput): Promise<RebuildSearchDocumentsResult> {
        const sourceIds = await this.query.sourceIdsUsing(input.entityType, input.entityId);
        let rebuilt = 0;
        let changed = 0;
        for (let start = 0; start < sourceIds.length; start += this.batchSize) {
            const batch = sourceIds.slice(start, start + this.batchSize);
            const result = await this.rebuildBatch(batch);
            rebuilt += result.rebuilt;
            changed += result.changed;
        }
        if (changed > 0) await this.queue.enqueueEmbeddings();
        return { rebuilt, changed };
    }

    private rebuildBatch(sourceIds: readonly string[]): Promise<RebuildSearchDocumentsResult> {
        return this.store.inTransaction(async (tx) => {
            const dictionaries = await tx.readDictionaries();
            let rebuilt = 0;
            let changed = 0;
            for (const sourceId of sourceIds) {
                const record = await tx.loadRecordForUpdate(sourceId);
                if (record === null) continue;
                const plan = await tx.loadRecordPlan(record.ownerType, record.ownerId);
                const draft = buildSearchDocuments(plan, dictionaries).at(0);
                if (draft === undefined) continue;
                const { isContentChanged } = await tx.upsertSearchDocument(draft);
                rebuilt += 1;
                if (isContentChanged) changed += 1;
            }
            return { rebuilt, changed };
        });
    }
}
