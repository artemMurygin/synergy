import { randomUUID } from 'node:crypto';
import {
    catalogDictionariesFromSeed,
    type CatalogDictionaries,
} from '../../../price-policy-rag/domain/catalog-dictionaries';
import type { CatalogPlan } from '../../../price-policy-rag/domain/catalog-plan';
import type { SearchDocumentDraft } from '../../../price-policy-rag/domain/search-document';
import type { CatalogEditChange } from '../../domain/catalog-edit';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    nextSourceId,
    type CatalogRecord,
    type CatalogRecordFields,
    type RecordKind,
} from '../../domain/catalog-record';
import { unmarkedEntity, type EntityMark, type EntityType } from '../../domain/entity-mark';
import {
    CatalogEditorStorePort,
    type CatalogEditorTransaction,
    type NewRecordInfo,
} from '../../domain/ports/catalog-editor-store.port';
import { RecordVersion } from '../../domain/record-version';

interface State {
    records: Map<string, CatalogRecord>;
    marks: Map<string, EntityMark>;
    documents: Map<string, SearchDocumentDraft>;
}

const markKey = (type: EntityType, key: string): string => `${type}:${key}`;
const documentKey = (type: string, id: string): string => `${type}:${id}`;

/**
 * Дубль `CatalogEditorStorePort` для тестов use case'ов: записи, отметки и документы в памяти.
 * Транзакция откатывается при исключении. `applyChange` кладёт `change.record` как есть:
 * корректность операций проверяют интеграционные тесты настоящего хранилища.
 */
export class InMemoryCatalogEditorStore extends CatalogEditorStorePort {
    private state: State = { records: new Map(), marks: new Map(), documents: new Map() };
    dictionaries: CatalogDictionaries = catalogDictionariesFromSeed();
    /** Сколько раз открывалась транзакция. */
    transactions = 0;

    seed(record: CatalogRecord): void {
        this.state.records.set(record.sourceId, record);
    }

    get(sourceId: string): CatalogRecord | undefined {
        return this.state.records.get(sourceId);
    }

    all(): CatalogRecord[] {
        return [...this.state.records.values()];
    }

    markOf(type: EntityType, key: string): EntityMark | undefined {
        return this.state.marks.get(markKey(type, key));
    }

    documentOf(ownerType: RecordKind, ownerId: string): SearchDocumentDraft | undefined {
        return this.state.documents.get(documentKey(ownerType, ownerId));
    }

    async inTransaction<T>(work: (tx: CatalogEditorTransaction) => Promise<T>): Promise<T> {
        this.transactions += 1;
        const backup: State = {
            records: new Map(this.state.records),
            marks: new Map(this.state.marks),
            documents: new Map(this.state.documents),
        };
        try {
            return await work(this.createTransaction());
        } catch (error) {
            this.state = backup;
            throw error;
        }
    }

    private createTransaction(): CatalogEditorTransaction {
        return {
            loadRecordForUpdate: (sourceId) => {
                const record = this.state.records.get(sourceId);
                if (record === undefined) return Promise.resolve(null);
                const mark = this.state.marks.get(markKey(record.ownerType, sourceId));
                return Promise.resolve(
                    mark === undefined ? record : { ...record, mark, version: mark.version },
                );
            },
            applyChange: (record: CatalogRecord, change: CatalogEditChange) => {
                this.state.records.set(record.sourceId, change.record);
                return Promise.resolve();
            },
            insertRecord: (
                kind: RecordKind,
                fields: CatalogRecordFields,
                info: NewRecordInfo | null,
                qualificationProjectId: string | null = null,
            ) => {
                const sourceId = nextSourceId(kind, this.maxId(kind));
                const hasInfo =
                    info !== null && Object.values(info).some((v) => v !== null && v.trim() !== '');
                const record: CatalogRecord = {
                    ownerType: kind,
                    ownerId: randomUUID(),
                    sourceId,
                    version: RecordVersion.initial(),
                    fields,
                    info: hasInfo ? { id: randomUUID(), sections: { ...info } } : null,
                    offers: [],
                    exams: [],
                    qualificationProjectId,
                    mark: unmarkedEntity(kind, sourceId),
                };
                this.state.records.set(sourceId, record);
                return Promise.resolve(record);
            },
            deleteRecord: (record: CatalogRecord) => {
                this.state.records.delete(record.sourceId);
                this.state.documents.delete(documentKey(record.ownerType, record.ownerId));
                return Promise.resolve();
            },
            maxSourceId: (kind: RecordKind) => Promise.resolve(this.maxId(kind)),
            bumpMark: (
                entityType: EntityType,
                entityKey: string,
                expected: RecordVersion,
                editor: CatalogEditor,
                at: Date,
                isDeleted = false,
            ) => {
                const key = markKey(entityType, entityKey);
                const current = this.state.marks.get(key)?.version ?? RecordVersion.initial();
                if (!current.equals(expected)) return Promise.resolve(false);
                this.state.marks.set(key, {
                    entityType,
                    entityKey,
                    version: expected.next(),
                    updatedAt: at,
                    updatedBy: editor.userId,
                    isDeleted,
                });
                return Promise.resolve(true);
            },
            userLogin: (userId: string) => Promise.resolve(`login-${userId}`),
            readDictionaries: () => Promise.resolve(this.dictionaries),
            loadRecordPlan: (_ownerType: RecordKind, _ownerId: string): Promise<CatalogPlan> =>
                Promise.reject(
                    new Error('loadRecordPlan не поддерживается дублем: подмените в тесте'),
                ),
            upsertSearchDocument: (draft: SearchDocumentDraft) => {
                const key = documentKey(draft.ownerType, draft.ownerId);
                const previous = this.state.documents.get(key);
                this.state.documents.set(key, draft);
                return Promise.resolve({
                    isContentChanged: previous?.contentHash !== draft.contentHash,
                });
            },
        };
    }

    private maxId(kind: RecordKind): string | null {
        const numeric = (id: string): number => Number(/(\d+)$/.exec(id)?.[1] ?? 0);
        const ids = [...this.state.records.values()]
            .filter((r) => r.ownerType === kind)
            .map((r) => r.sourceId);
        if (ids.length === 0) return null;
        return ids.reduce((max, id) => (numeric(id) > numeric(max) ? id : max));
    }
}
