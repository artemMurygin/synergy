import type { CatalogRecord } from '../domain/catalog-record';
import type { CatalogEditor } from '../domain/catalog-editor';
import type { EntityType } from '../domain/entity-mark';
import type { RecordVersion } from '../domain/record-version';

/** Запись целиком для ответа: агрегат с актуальными версией и отметкой. */
export type CatalogRecordView = CatalogRecord;

/** Запись после успешной правки: версия и отметка нового состояния. */
export function withNewMark(
    record: CatalogRecord,
    entityType: EntityType,
    expected: RecordVersion,
    editor: CatalogEditor,
    at: Date,
    isDeleted = false,
    updatedByLogin: string | null = null,
): CatalogRecordView {
    const version = expected.next();
    return {
        ...record,
        version,
        mark: {
            entityType,
            entityKey: record.sourceId,
            version,
            updatedAt: at,
            updatedBy: editor.userId,
            updatedByLogin,
            isDeleted,
        },
    };
}
