import { describe, expect, it, vi } from 'vitest';
import type { CatalogPlan, ProgramRow } from '../../../price-policy-rag/domain/catalog-plan';
import { RebuildSearchDocumentsUseCase } from '../../application/use-cases/rebuild-search-documents.use-case';
import { CATALOG_EDITOR_CONFIG } from '../../catalog-editor.config';
import type { RecordKind } from '../../domain/catalog-record';
import { CatalogEditorQueryPort } from '../../domain/ports/catalog-editor-query.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import type { CatalogEditorTransaction } from '../../domain/ports/catalog-editor-store.port';
import { createProgramRecord } from '../domain/catalog-record.fixtures';
import { InMemoryCatalogEditorStore } from '../support/in-memory-catalog-editor-store';

const sourceIdOf = (n: number): string => `ПРГ-${String(n).padStart(4, '0')}`;

function programRow(ownerId: string, sourceId: string): ProgramRow {
    return {
        id: ownerId,
        sourceId,
        organisationId: 'o1',
        levelCode: 'БАК',
        hasGovernmentSupport: false,
        specialization: null,
        direction: 'Экономика',
        profile: 'Финансы',
        faculty: null,
        directionCode: null,
        qualificationDiploma: null,
        qualificationProjectId: null,
        productPresentation: null,
        curriculum: null,
        programInfoId: null,
        notes: null,
    };
}

/** Хранилище, у которого план записи строится из имени организации, меняемого тестом. */
class PlanStore extends InMemoryCatalogEditorStore {
    organisationName = 'Синергия';
    failOnPlanFor: string | null = null;
    readonly dictionaryReads = vi.fn();

    override inTransaction<T>(work: (tx: CatalogEditorTransaction) => Promise<T>): Promise<T> {
        return super.inTransaction((tx) =>
            work({
                ...tx,
                readDictionaries: () => {
                    this.dictionaryReads();
                    return tx.readDictionaries();
                },
                loadRecordPlan: (_kind: RecordKind, ownerId: string): Promise<CatalogPlan> => {
                    if (ownerId === this.failOnPlanFor) return Promise.reject(new Error('сбой'));
                    const sourceId = `ПРГ-${ownerId.replace('uuid-', '')}`;
                    return Promise.resolve({
                        organisations: [{ id: 'o1', name: this.organisationName, notes: null }],
                        qualificationProjects: [],
                        programInfos: [],
                        programs: [programRow(ownerId, sourceId)],
                        programOffers: [],
                        offerPrices: [],
                        programExams: [],
                        courseInfos: [],
                        courses: [],
                        courseOffers: [],
                        coursePrices: [],
                        searchDocuments: [],
                        warnings: [],
                    });
                },
            }),
        );
    }
}

class StubQuery extends CatalogEditorQueryPort {
    constructor(private readonly ids: readonly string[]) {
        super();
    }
    list = vi.fn();
    organisations = vi.fn();
    qualificationProjects = vi.fn();
    dictionaries = vi.fn();
    impact = vi.fn();
    sourceIdsUsing = vi.fn(() => Promise.resolve(this.ids));
}

class StubQueue extends CatalogEditorQueuePort {
    enqueueEmbeddings = vi.fn(() => Promise.resolve());
    enqueueRebuild = vi.fn(() => Promise.resolve());
}

function setup(count: number): {
    store: PlanStore;
    queue: StubQueue;
    query: StubQuery;
    useCase: RebuildSearchDocumentsUseCase;
} {
    const store = new PlanStore();
    const ids: string[] = [];
    for (let n = 1; n <= count; n += 1) {
        const sourceId = sourceIdOf(n);
        ids.push(sourceId);
        store.seed(
            createProgramRecord({ sourceId, ownerId: `uuid-${String(n).padStart(4, '0')}` }),
        );
    }
    const query = new StubQuery(ids);
    const queue = new StubQueue();
    return { store, queue, query, useCase: new RebuildSearchDocumentsUseCase(store, query, queue) };
}

describe('RebuildSearchDocumentsUseCase', () => {
    it('размер партии - 50 из конфига', () => {
        expect(CATALOG_EDITOR_CONFIG.base.rebuildBatchSize).toBe(50);
    });

    it('делит записи на партии по 50, каждая - отдельная транзакция', async () => {
        const { store, useCase } = setup(120);

        const result = await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(store.transactions).toBe(3);
        expect(result).toEqual({ rebuilt: 120, changed: 120 });
    });

    it('читает справочники в каждой партии', async () => {
        const { store, useCase } = setup(51);

        await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(store.dictionaryReads).toHaveBeenCalledTimes(2);
    });

    it('после пересборки с изменениями ставит эмбеддинги один раз', async () => {
        const { queue, useCase } = setup(120);

        await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(queue.enqueueEmbeddings).toHaveBeenCalledTimes(1);
    });

    it('ничего не ставит в очередь, если ни один документ не изменился', async () => {
        const { queue, useCase } = setup(3);
        await useCase.execute({ entityType: 'organisation', entityId: 'o1' });
        queue.enqueueEmbeddings.mockClear();

        const result = await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(result).toEqual({ rebuilt: 3, changed: 0 });
        expect(queue.enqueueEmbeddings).not.toHaveBeenCalled();
    });

    it('считает изменённым документ с новым названием организации', async () => {
        const { store, useCase } = setup(2);
        await useCase.execute({ entityType: 'organisation', entityId: 'o1' });
        store.organisationName = 'Университет Синергия';

        const result = await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(result).toEqual({ rebuilt: 2, changed: 2 });
    });

    it('пропускает запись, удалённую до начала партии', async () => {
        const { query, useCase } = setup(2);
        query.sourceIdsUsing.mockResolvedValue([sourceIdOf(1), 'ПРГ-9999', sourceIdOf(2)]);

        const result = await useCase.execute({ entityType: 'organisation', entityId: 'o1' });

        expect(result).toEqual({ rebuilt: 2, changed: 2 });
    });

    it('при сбое второй партии сохраняет первую и пробрасывает ошибку', async () => {
        const { store, queue, useCase } = setup(60);
        store.failOnPlanFor = 'uuid-0055';

        await expect(
            useCase.execute({ entityType: 'organisation', entityId: 'o1' }),
        ).rejects.toThrow('сбой');

        expect(store.documentOf('program', 'uuid-0001')).toBeDefined();
        expect(store.documentOf('program', 'uuid-0055')).toBeUndefined();
        expect(queue.enqueueEmbeddings).not.toHaveBeenCalled();
    });

    it('без записей не открывает транзакций', async () => {
        const { store, queue, useCase } = setup(0);

        const result = await useCase.execute({ entityType: 'program_level', entityId: '1' });

        expect(result).toEqual({ rebuilt: 0, changed: 0 });
        expect(store.transactions).toBe(0);
        expect(queue.enqueueEmbeddings).not.toHaveBeenCalled();
    });
});
