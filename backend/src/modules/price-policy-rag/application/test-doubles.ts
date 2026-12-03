import type { IdGenerator } from './id-generator';
import { CATALOG_TABLE_NAMES, type CatalogPlan, type TableCounts } from '../domain/catalog-plan';
import type { SourceGrid } from '../domain/catalog-source';
import {
    CatalogHasManualEditsError,
    CatalogNotEmptyError,
    EmbeddingRequestError,
} from '../domain/errors';
import { CatalogSourcePort } from '../domain/ports/catalog-source.port';
import {
    CatalogStorePort,
    type DocumentToEmbed,
    type EmbeddingToSave,
    type WritePlanOptions,
    type WritePlanResult,
} from '../domain/ports/catalog-store.port';
import { EmbeddingClientPort, type EmbedResult } from '../domain/ports/embedding-client.port';
import type { SearchDocumentOwnerType } from '../domain/search-document';

export const EMBEDDING_DIMENSIONS = 1536;

export function emptyTableCounts(): TableCounts {
    return {
        organisation: 0,
        qualification_project: 0,
        program_info: 0,
        programs: 0,
        program_offers: 0,
        offer_prices: 0,
        program_exams: 0,
        course_info: 0,
        courses: 0,
        course_offers: 0,
        course_prices: 0,
        search_documents: 0,
    };
}

/** Источник на готовых SourceGrid. Считает обращения к листам. */
export class InMemoryCatalogSource extends CatalogSourcePort {
    readonly reads = { programs: 0, courses: 0, qualificationProjects: 0 };

    constructor(
        private readonly grids: {
            readonly programs: SourceGrid;
            readonly courses: SourceGrid;
            readonly qualificationProjects: SourceGrid;
        },
    ) {
        super();
    }

    readPrograms(): Promise<SourceGrid> {
        this.reads.programs += 1;
        return Promise.resolve(this.grids.programs);
    }

    readCourses(): Promise<SourceGrid> {
        this.reads.courses += 1;
        return Promise.resolve(this.grids.courses);
    }

    readQualificationProjects(): Promise<SourceGrid> {
        this.reads.qualificationProjects += 1;
        return Promise.resolve(this.grids.qualificationProjects);
    }
}

interface StoredDocument {
    summary: string;
    contentHash: string;
    embeddingModel: string | null;
    vector: readonly number[] | null;
}

const documentKey = (ownerType: SearchDocumentOwnerType, ownerId: string): string =>
    `${ownerType}:${ownerId}`;

/** Хранилище в памяти: пустота, replace, перенос эмбеддингов по content_hash и модели. */
export class InMemoryCatalogStore extends CatalogStorePort {
    plan: CatalogPlan | null = null;
    writeCalls = 0;
    /** Число отметок ручных правок редактора (записи, организации, проекты). */
    manualEditMarks = 0;
    private counts: TableCounts = emptyTableCounts();
    private readonly documents = new Map<string, StoredDocument>();

    writePlan(plan: CatalogPlan, options: WritePlanOptions): Promise<WritePlanResult> {
        const filled = CATALOG_TABLE_NAMES.some((name) => this.counts[name] > 0);
        if (filled && !options.replace) {
            return Promise.reject(new CatalogNotEmptyError(this.counts));
        }
        if (options.replace && this.manualEditMarks > 0) {
            if (!options.overwriteEdits) {
                return Promise.reject(new CatalogHasManualEditsError(this.manualEditMarks));
            }
            this.manualEditMarks = 0;
        }
        this.writeCalls += 1;
        const previous = new Map(this.documents);
        this.documents.clear();
        let reusedEmbeddings = 0;
        for (const draft of plan.searchDocuments) {
            const key = documentKey(draft.ownerType, draft.ownerId);
            const old = previous.get(key);
            const reusable =
                old?.contentHash === draft.contentHash &&
                old.embeddingModel === options.embeddingModel &&
                old.vector !== null
                    ? old
                    : null;
            if (reusable) reusedEmbeddings += 1;
            this.documents.set(key, {
                summary: draft.summary,
                contentHash: draft.contentHash,
                embeddingModel: reusable?.embeddingModel ?? null,
                vector: reusable?.vector ?? null,
            });
        }
        this.plan = plan;
        this.counts = {
            organisation: plan.organisations.length,
            qualification_project: plan.qualificationProjects.length,
            program_info: plan.programInfos.length,
            programs: plan.programs.length,
            program_offers: plan.programOffers.length,
            offer_prices: plan.offerPrices.length,
            program_exams: plan.programExams.length,
            course_info: plan.courseInfos.length,
            courses: plan.courses.length,
            course_offers: plan.courseOffers.length,
            course_prices: plan.coursePrices.length,
            search_documents: plan.searchDocuments.length,
        };
        return Promise.resolve({ written: this.counts, reusedEmbeddings });
    }

    countCatalogRows(): Promise<TableCounts> {
        return Promise.resolve(this.counts);
    }

    findDocumentsWithoutEmbedding(model: string): Promise<DocumentToEmbed[]> {
        const result: DocumentToEmbed[] = [];
        for (const [key, doc] of this.documents) {
            if (doc.vector !== null && doc.embeddingModel === model) continue;
            const separator = key.indexOf(':');
            const ownerType = key.slice(0, separator) === 'program' ? 'program' : 'course';
            result.push({
                ownerType,
                ownerId: key.slice(separator + 1),
                summary: doc.summary,
                contentHash: doc.contentHash,
            });
        }
        result.sort(
            (a, b) => a.ownerType.localeCompare(b.ownerType) || a.ownerId.localeCompare(b.ownerId),
        );
        return Promise.resolve(result);
    }

    saveEmbeddings(model: string, items: readonly EmbeddingToSave[]): Promise<number> {
        let saved = 0;
        for (const item of items) {
            const doc = this.documents.get(documentKey(item.ownerType, item.ownerId));
            if (doc?.contentHash !== item.contentHash) continue;
            doc.embeddingModel = model;
            doc.vector = item.vector;
            saved += 1;
        }
        return Promise.resolve(saved);
    }

    /** Для проверок в тестах: сколько документов уже с эмбеддингом заданной модели. */
    embeddedCount(model: string): number {
        let count = 0;
        for (const doc of this.documents.values()) {
            if (doc.vector !== null && doc.embeddingModel === model) count += 1;
        }
        return count;
    }
}

export interface FakeEmbeddingOptions {
    /** Номера вызовов embed (с 1), на которых бросается ошибка. */
    readonly failOnCalls?: readonly number[];
    readonly failStatus?: number | null;
    /** Длина векторов; по умолчанию 1536. */
    readonly dimensions?: number;
    readonly tokensPerText?: number;
}

/** Клиент эмбеддингов: детерминированные векторы длины 1536, ошибки по номеру вызова. */
export class FakeEmbeddingClient extends EmbeddingClientPort {
    readonly batches: string[][] = [];

    constructor(private readonly options: FakeEmbeddingOptions = {}) {
        super();
    }

    embed(texts: readonly string[]): Promise<EmbedResult> {
        this.batches.push([...texts]);
        const call = this.batches.length;
        if (this.options.failOnCalls?.includes(call) === true) {
            return Promise.reject(
                new EmbeddingRequestError(
                    `Тестовый сбой эмбеддингов на вызове ${String(call)}`,
                    this.options.failStatus ?? 500,
                    true,
                ),
            );
        }
        const size = this.options.dimensions ?? EMBEDDING_DIMENSIONS;
        const vectors = texts.map((text) => {
            const seed = (text.length % 97) + 1;
            return Array.from({ length: size }, (_, i) => ((i + seed) % 13) / 13);
        });
        return Promise.resolve({
            vectors,
            totalTokens: texts.length * (this.options.tokensPerText ?? 10),
        });
    }
}

export function createSequentialIdGenerator(): IdGenerator {
    let counter = 0;
    return () => {
        counter += 1;
        return `id-${String(counter)}`;
    };
}
