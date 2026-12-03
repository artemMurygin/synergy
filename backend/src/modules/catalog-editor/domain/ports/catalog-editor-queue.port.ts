import type { EntityType } from '../entity-mark';

/** Фоновые задачи редактора (D8). Ставятся после коммита правки. */
export abstract class CatalogEditorQueuePort {
    /** Досчёт эмбеддингов изменённых документов (постоянный jobId, с задержкой). */
    abstract enqueueEmbeddings(): Promise<void>;

    /** Пересборка документов записей, использующих сущность (идемпотентна). */
    abstract enqueueRebuild(entityType: EntityType, entityId: string): Promise<void>;
}
