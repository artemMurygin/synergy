import { buildSearchDocuments } from '../../price-policy-rag/domain/search-document';
import type { CatalogRecord } from '../domain/catalog-record';
import type { CatalogEditorTransaction } from '../domain/ports/catalog-editor-store.port';

/**
 * Пересобирает поисковый документ записи из текущих данных транзакции (D6).
 * `true` - хеш изменился (эмбеддинг сброшен, нужна фоновая задача).
 */
export async function rebuildRecordDocument(
    tx: CatalogEditorTransaction,
    record: CatalogRecord,
): Promise<boolean> {
    const dictionaries = await tx.readDictionaries();
    const plan = await tx.loadRecordPlan(record.ownerType, record.ownerId);
    const draft = buildSearchDocuments(plan, dictionaries).at(0);
    if (draft === undefined) {
        throw new Error(`Документ записи ${record.sourceId} не собран: запись не найдена в плане`);
    }
    const { isContentChanged } = await tx.upsertSearchDocument(draft);
    return isContentChanged;
}
