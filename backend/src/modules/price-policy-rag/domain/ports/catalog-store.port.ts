import type { CatalogPlan, TableCounts } from '../catalog-plan';
import type { SearchDocumentOwnerType } from '../search-document';

export interface WritePlanOptions {
    readonly replace: boolean;
    /** Разрешает --replace стереть отметки ручных правок редактора каталога. */
    readonly overwriteEdits: boolean;
    readonly embeddingModel: string;
}

export interface WritePlanResult {
    readonly written: TableCounts;
    readonly reusedEmbeddings: number;
}

export interface DocumentToEmbed {
    readonly ownerType: SearchDocumentOwnerType;
    readonly ownerId: string;
    readonly summary: string;
    readonly contentHash: string;
}

export interface EmbeddingToSave {
    readonly ownerType: SearchDocumentOwnerType;
    readonly ownerId: string;
    readonly contentHash: string;
    readonly vector: readonly number[];
}

/** Хранилище каталога: запись плана одной транзакцией и эмбеддинги. */
export abstract class CatalogStorePort {
    /**
     * Бросает CatalogNotEmptyError, если таблицы не пусты и replace=false;
     * CatalogHasManualEditsError, если replace=true без overwriteEdits и есть отметки правок записей.
     */
    abstract writePlan(plan: CatalogPlan, options: WritePlanOptions): Promise<WritePlanResult>;
    abstract countCatalogRows(): Promise<TableCounts>;
    abstract findDocumentsWithoutEmbedding(model: string): Promise<DocumentToEmbed[]>;
    /** Пишет только если content_hash в БД совпадает; возвращает число записанных. */
    abstract saveEmbeddings(model: string, items: readonly EmbeddingToSave[]): Promise<number>;
}
