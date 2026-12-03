import type { PinoLogger } from 'nestjs-pino';
import type { CatalogPlan } from '../../../price-policy-rag/domain/catalog-plan';
import type { SearchDocumentDraft } from '../../../price-policy-rag/domain/search-document';
import type {
    CatalogRecord,
    CourseFields,
    ProgramFields,
    RecordKind,
} from '../../domain/catalog-record';
import type { EntityType } from '../../domain/entity-mark';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import {
    CatalogEditorStorePort,
    type CatalogEditorTransaction,
} from '../../domain/ports/catalog-editor-store.port';
import { InMemoryCatalogEditorStore } from './in-memory-catalog-editor-store';

export const EDITOR = { userId: 'user-1' } as const;

export class FakeAccess extends CatalogEditAccessPort {
    allowed = true;
    calls: string[] = [];

    canEdit(userId: string): Promise<boolean> {
        this.calls.push(userId);
        return Promise.resolve(this.allowed);
    }
}

export class FakeQueue extends CatalogEditorQueuePort {
    embeddings = 0;
    rebuilds: { entityType: EntityType; entityId: string }[] = [];

    enqueueEmbeddings(): Promise<void> {
        this.embeddings += 1;
        return Promise.resolve();
    }

    enqueueRebuild(entityType: EntityType, entityId: string): Promise<void> {
        this.rebuilds.push({ entityType, entityId });
        return Promise.resolve();
    }
}

const EMPTY_PLAN: CatalogPlan = {
    organisations: [],
    qualificationProjects: [],
    programInfos: [],
    programs: [],
    programOffers: [],
    offerPrices: [],
    programExams: [],
    courseInfos: [],
    courses: [],
    courseOffers: [],
    coursePrices: [],
    searchDocuments: [],
    warnings: [],
};

/** Мини-план записи для `buildSearchDocuments` (как `loadRecordPlan` настоящего хранилища). */
export function planOf(record: CatalogRecord): CatalogPlan {
    if (record.ownerType === 'program') {
        const f = record.fields as ProgramFields;
        return {
            ...EMPTY_PLAN,
            programs: [
                {
                    id: record.ownerId,
                    sourceId: record.sourceId,
                    organisationId: null,
                    levelCode: f.level,
                    hasGovernmentSupport: f.governmentSupport,
                    specialization: f.specialization,
                    direction: f.direction,
                    profile: f.profile,
                    faculty: f.faculty,
                    directionCode: f.directionCode,
                    qualificationDiploma: f.qualificationDiploma,
                    qualificationProjectId: null,
                    productPresentation: f.presentation,
                    curriculum: f.curriculum,
                    programInfoId: null,
                    notes: f.notes,
                },
            ],
            programOffers: record.offers.map((o) => ({
                id: o.id,
                programId: record.ownerId,
                studyFormatCode: o.studyFormatCode ?? '',
                admissionBaseCode: o.admissionBaseCode,
                duration: o.duration,
                notes: o.notes,
            })),
            offerPrices: record.offers.flatMap((o) =>
                o.prices.map((p) => ({
                    id: p.id,
                    offerId: o.id,
                    period: p.period ?? 'first_year',
                    kind: p.kind as 'standard' | 'job_guarantee',
                    amount: p.amount.rubles,
                })),
            ),
        };
    }
    const f = record.fields as CourseFields;
    return {
        ...EMPTY_PLAN,
        courses: [
            {
                id: record.ownerId,
                sourceIds: [record.sourceId],
                organisationId: null,
                kindCode: f.courseKind,
                name: f.name,
                direction: f.direction,
                document: f.document,
                curriculum: f.curriculum,
                productPresentation: f.presentation,
                courseInfoId: null,
                notes: f.notes,
            },
        ],
    };
}

/**
 * Хранилище для тестов use case'ов: дубль в памяти + `loadRecordPlan` из состояния и
 * точечные сбои пересборки документа.
 */
export class PlannedCatalogEditorStore extends CatalogEditorStorePort {
    readonly inner = new InMemoryCatalogEditorStore();
    failOnUpsert = false;

    seed(record: CatalogRecord): void {
        this.inner.seed(record);
    }

    get(sourceId: string): CatalogRecord | undefined {
        return this.inner.get(sourceId);
    }

    markOf(type: EntityType, key: string): ReturnType<InMemoryCatalogEditorStore['markOf']> {
        return this.inner.markOf(type, key);
    }

    documentOf(kind: RecordKind, id: string): SearchDocumentDraft | undefined {
        return this.inner.documentOf(kind, id);
    }

    inTransaction<T>(work: (tx: CatalogEditorTransaction) => Promise<T>): Promise<T> {
        return this.inner.inTransaction((tx) =>
            work({
                ...tx,
                loadRecordPlan: (kind, ownerId) => {
                    const record = this.inner
                        .all()
                        .find((r) => r.ownerType === kind && r.ownerId === ownerId);
                    return Promise.resolve(record ? planOf(record) : EMPTY_PLAN);
                },
                upsertSearchDocument: (draft) => {
                    if (this.failOnUpsert) return Promise.reject(new Error('сбой пересборки'));
                    return tx.upsertSearchDocument(draft);
                },
            }),
        );
    }
}

/** Логгер-заглушка: запоминает вызовы warn. */
export class FakeLogger {
    warnings: { fields: Record<string, unknown>; message: string }[] = [];

    setContext(): void {
        return undefined;
    }

    warn(fields: Record<string, unknown>, message: string): void {
        this.warnings.push({ fields, message });
    }

    asPino(): PinoLogger {
        return this as unknown as PinoLogger;
    }
}
