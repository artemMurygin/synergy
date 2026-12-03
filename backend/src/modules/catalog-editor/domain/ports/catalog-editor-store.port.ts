import type { CatalogDictionaries } from '../../../price-policy-rag/domain/catalog-dictionaries';
import type { CatalogPlan } from '../../../price-policy-rag/domain/catalog-plan';
import type { SearchDocumentDraft } from '../../../price-policy-rag/domain/search-document';
import type { CatalogEditChange } from '../catalog-edit';
import type { CatalogEditor } from '../catalog-editor';
import type { CatalogRecord, CatalogRecordFields, RecordKind } from '../catalog-record';
import type { EntityType } from '../entity-mark';
import type { RecordVersion } from '../record-version';

/** Разделы описания новой записи: ключ раздела -> текст (пустые игнорируются). */
export type NewRecordInfo = Readonly<Record<string, string | null>>;

/** Операции над агрегатом записи каталога внутри одной транзакции. */
export interface CatalogEditorTransaction {
    /** Запись с вариантами, ценами, испытаниями, описанием и отметкой под `FOR UPDATE`; нет - `null`. */
    loadRecordForUpdate(sourceId: string): Promise<CatalogRecord | null>;

    /** Применяет операции изменения к таблицам; `23505` - `CatalogEditDuplicateError`. */
    applyChange(record: CatalogRecord, change: CatalogEditChange): Promise<void>;

    /**
     * Создаёт запись с `source_id` = max+1 (под блокировкой `source-id`), описание - если есть
     * непустой раздел. Версию-отметку не пишет: её ставит use case через `bumpMark`.
     */
    insertRecord(
        kind: RecordKind,
        fields: CatalogRecordFields,
        info: NewRecordInfo | null,
        qualificationProjectId?: string | null,
    ): Promise<CatalogRecord>;

    /** Удаляет запись: варианты и цены каскадом, испытания, документ, описание. Отметку ставит `bumpMark`. */
    deleteRecord(record: CatalogRecord): Promise<void>;

    /** Максимальный `source_id` вида под `pg_advisory_xact_lock`; нет записей - `null`. */
    maxSourceId(kind: RecordKind): Promise<string | null>;

    /**
     * Поднимает версию отметки (upsert с условием версии). `false`: версия устарела,
     * ничего не записано.
     */
    bumpMark(
        entityType: EntityType,
        entityKey: string,
        expected: RecordVersion,
        editor: CatalogEditor,
        at: Date,
        isDeleted?: boolean,
    ): Promise<boolean>;

    /** Логин пользователя для отметки в ответе; нет - `null`. */
    userLogin(userId: string): Promise<string | null>;

    /** Справочники без кеша в этой же транзакции. */
    readDictionaries(): Promise<CatalogDictionaries>;

    /** Мини-план одной записи для `buildSearchDocuments`. */
    loadRecordPlan(ownerType: RecordKind, ownerId: string): Promise<CatalogPlan>;

    /** Пишет документ; при смене хеша сбрасывает эмбеддинг. */
    upsertSearchDocument(draft: SearchDocumentDraft): Promise<{ isContentChanged: boolean }>;
}

/** Хранилище редактора каталога: транзакция с shared lock загрузчика. */
export abstract class CatalogEditorStorePort {
    abstract inTransaction<T>(work: (tx: CatalogEditorTransaction) => Promise<T>): Promise<T>;
}
