import type { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCatalogLoad, type CliDeps } from '../../../../../scripts/catalog-load/cli';
import coursesGridJson from '../../../price-policy-rag/application/fixtures/courses.grid.json';
import programsGridJson from '../../../price-policy-rag/application/fixtures/programs.grid.json';
import qualificationGridJson from '../../../price-policy-rag/application/fixtures/qualification.grid.json';
import {
    FakeEmbeddingClient,
    InMemoryCatalogSource,
} from '../../../price-policy-rag/application/test-doubles';
import { ComputeEmbeddingsUseCase } from '../../../price-policy-rag/application/use-cases/compute-embeddings.use-case';
import { SearchCatalogUseCase } from '../../../price-policy-rag/application/use-cases/search-catalog.use-case';
import { CatalogSearchQuery } from '../../../price-policy-rag/infrastructure/persistence/catalog-search-query';
import { CatalogStore } from '../../../price-policy-rag/infrastructure/persistence/catalog-store';
import { CatalogEditForbiddenError } from '../../domain/errors';
import type { EntityType } from '../../domain/entity-mark';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import { CatalogEditorQuery } from '../../infrastructure/persistence/catalog-editor-query';
import { CatalogReferenceStore } from '../../infrastructure/persistence/catalog-reference-store';
import { CreateCatalogRecordUseCase } from '../../application/use-cases/create-catalog-record.use-case';
import { EditCatalogRecordUseCase } from '../../application/use-cases/edit-catalog-record.use-case';
import { ManageDictionariesUseCase } from '../../application/use-cases/manage-dictionaries.use-case';
import { RebuildSearchDocumentsUseCase } from '../../application/use-cases/rebuild-search-documents.use-case';
import { RefreshCatalogEmbeddingsUseCase } from '../../application/use-cases/refresh-catalog-embeddings.use-case';
import {
    CatalogDictionaryReader,
    readCatalogDictionaries,
} from '../../../price-policy-rag/infrastructure/persistence/catalog-dictionary-reader';
import { CatalogEditorStore } from '../../infrastructure/persistence/catalog-editor-store';
import {
    createTestDb,
    hasDb,
    seedCatalog,
    type SeededCatalog,
    type TestDb,
} from '../infrastructure/persistence/catalog-editor-db.fixtures';

type RebuildEntity = Parameters<RebuildSearchDocumentsUseCase['execute']>[0]['entityType'];

const MODEL = 'openai/text-embedding-3-small';

/** Доступ по списку разрешённых пользователей (вместо роли `catalog.edit` из auth). */
class ListAccess extends CatalogEditAccessPort {
    readonly allowed = new Set<string>();

    canEdit(userId: string): Promise<boolean> {
        return Promise.resolve(this.allowed.has(userId));
    }
}

/** Очередь в процессе: задачи копятся и выполняются `drain()` (вместо BullMQ). */
class InProcessQueue extends CatalogEditorQueuePort {
    readonly jobs: {
        name: 'embeddings' | 'rebuild';
        entityType?: RebuildEntity;
        entityId?: string;
    }[] = [];

    enqueueEmbeddings(): Promise<void> {
        if (!this.jobs.some((j) => j.name === 'embeddings')) this.jobs.push({ name: 'embeddings' });
        return Promise.resolve();
    }

    enqueueRebuild(entityType: EntityType, entityId: string): Promise<void> {
        this.jobs.push({ name: 'rebuild', entityType: entityType as RebuildEntity, entityId });
        return Promise.resolve();
    }
}

const logger = {
    setContext: () => undefined,
    warn: () => undefined,
    info: () => undefined,
    error: () => undefined,
} as unknown as PinoLogger;

describe.skipIf(!hasDb)('редактор каталога: сквозной сценарий', () => {
    let db: TestDb;
    let seed: SeededCatalog;
    let clock: number;
    let reader: CatalogDictionaryReader;
    let access: ListAccess;
    let queue: InProcessQueue;
    let embeddings: FakeEmbeddingClient;
    let edit: EditCatalogRecordUseCase;
    let create: CreateCatalogRecordUseCase;
    let dictionaries: ManageDictionariesUseCase;
    let rebuild: RebuildSearchDocumentsUseCase;
    let refresh: RefreshCatalogEmbeddingsUseCase;
    let search: SearchCatalogUseCase;

    beforeAll(async () => {
        db = await createTestDb('ce_e2e');
    });

    afterAll(async () => {
        await db.close();
    });

    beforeEach(async () => {
        seed = await seedCatalog(db.client);
        clock = 1_000_000;
        reader = new CatalogDictionaryReader(db.pool, 30_000, () => clock);
        access = new ListAccess();
        access.allowed.add(seed.userId);
        queue = new InProcessQueue();
        embeddings = new FakeEmbeddingClient();
        const store = new CatalogEditorStore(db.pool, readCatalogDictionaries);
        const query = new CatalogEditorQuery(db.pool);
        edit = new EditCatalogRecordUseCase(access, store, queue, logger);
        create = new CreateCatalogRecordUseCase(access, store, queue, logger);
        dictionaries = new ManageDictionariesUseCase(
            access,
            new CatalogReferenceStore(db.pool),
            query,
            queue,
            logger,
        );
        rebuild = new RebuildSearchDocumentsUseCase(store, query, queue);
        refresh = new RefreshCatalogEmbeddingsUseCase(
            new ComputeEmbeddingsUseCase(new CatalogStore(db.pool), embeddings),
        );
        search = new SearchCatalogUseCase(
            new CatalogSearchQuery(db.pool, reader),
            reader,
            null,
            null,
            logger,
            { embeddingModel: MODEL },
        );
    });

    const editor = (): { userId: string } => ({ userId: seed.userId });

    /** Выполняет накопленные задачи очереди, пока она не опустеет. */
    async function drain(): Promise<void> {
        while (queue.jobs.length > 0) {
            const job = queue.jobs.shift();
            if (job?.name === 'embeddings') {
                await refresh.execute({ model: MODEL });
            } else if (job?.entityType !== undefined && job.entityId !== undefined) {
                await rebuild.execute({ entityType: job.entityType, entityId: job.entityId });
            }
        }
    }

    const find = (
        kind: 'program' | 'course',
        queryText: string,
        formatGroup?: 'distance',
    ): ReturnType<SearchCatalogUseCase['execute']> =>
        search.execute({
            query: queryText,
            kind,
            filters: formatGroup === undefined ? {} : { formatGroup: [formatGroup] },
            sort: 'relevance',
            limit: 10,
        });

    it('правка цены программы видна поиску по ключевым словам', async () => {
        await edit.execute({
            editor: editor(),
            sourceId: 'ПРГ-0001',
            command: {
                type: 'update-price',
                expectedVersion: 1,
                offerId: seed.programOfferId,
                priceId: seed.firstYearPriceId,
                patch: { amount: 123456 },
            },
        });
        await drain();
        const found = await find('program', 'Клиническая психология');
        const card = found.results.find((c) => c.sourceId === 'ПРГ-0001');
        expect(card?.price).toContain('123 456');
    });

    it('созданный курс находится поиском', async () => {
        const created = await create.execute({
            editor: editor(),
            kind: 'course',
            fields: { name: 'Квантовая кулинария', organisationId: seed.orgId },
        });
        const offerAdded = await edit.execute({
            editor: editor(),
            sourceId: created.sourceId,
            command: {
                type: 'add-offer',
                expectedVersion: created.version.value,
                offer: { tariff: 'default', studyFormat: 'course_do', hours: 40 },
            },
        });
        await drain();
        expect(offerAdded.sourceId).toBe(created.sourceId);
        const found = await find('course', 'Квантовая кулинария');
        expect(found.results.map((c) => c.sourceId)).toContain(created.sourceId);
    });

    it('переименование формы обучения: после задачи пересборки документы содержат новое название', async () => {
        const formats = (
            await db.client.query<{ id: number }>(`SELECT id FROM study_formats WHERE code = 'pko'`)
        ).rows;
        const formatId = formats[0].id;
        await dictionaries.apply({
            editor: editor(),
            dictionary: 'study_format',
            command: {
                type: 'update',
                id: String(formatId),
                expectedVersion: 1,
                fields: { name: 'Заочная форма «Эксперимент»' },
            },
        });
        const before = await db.client.query(
            `SELECT 1 FROM search_documents WHERE summary LIKE '%Эксперимент%'`,
        );
        expect(before.rowCount).toBe(0);
        expect(queue.jobs.some((j) => j.name === 'rebuild')).toBe(true);
        clock += 31_000;
        await drain();
        const after = await db.client.query(
            `SELECT 1 FROM search_documents WHERE summary LIKE '%Заочная форма «Эксперимент»%'`,
        );
        expect(after.rowCount).toBeGreaterThan(0);
    });

    it('форма добавлена в группу distance: программа находится через format_group', async () => {
        await dictionaries.apply({
            editor: editor(),
            dictionary: 'study_format',
            command: {
                type: 'create',
                fields: { code: 'e2e_evening', name: 'Вечерний интенсив', groups: [] },
            },
        });
        const formatId = (
            await db.client.query<{ id: number }>(
                `SELECT id FROM study_formats WHERE code = 'e2e_evening'`,
            )
        ).rows[0].id;
        await edit.execute({
            editor: editor(),
            sourceId: 'ПРГ-0001',
            command: {
                type: 'add-offer',
                expectedVersion: 1,
                offer: { studyFormat: 'e2e_evening', admissionBase: 'spo' },
            },
        });
        await drain();
        clock += 31_000;
        const none = await find('program', 'Клиническая психология', 'distance');
        const offered = none.results.some((c) => c.formats.includes('Вечерний интенсив'));
        expect(offered).toBe(false);

        await dictionaries.apply({
            editor: editor(),
            dictionary: 'study_format',
            command: {
                type: 'update',
                id: String(formatId),
                expectedVersion: 2,
                fields: { groups: ['distance'] },
            },
        });
        clock += 31_000;
        const withGroup = await find('program', 'Клиническая психология', 'distance');
        expect(withGroup.results.map((c) => c.sourceId)).toContain('ПРГ-0001');
        expect(withGroup.results.find((c) => c.sourceId === 'ПРГ-0001')?.formats).toContain(
            'Вечерний интенсив',
        );
    });

    it('пользователь без catalog.edit получает отказ', async () => {
        access.allowed.clear();
        await expect(
            edit.execute({
                editor: editor(),
                sourceId: 'ПРГ-0001',
                command: {
                    type: 'update-record',
                    expectedVersion: 1,
                    fields: { notes: 'x' },
                },
            }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
    });

    it('catalog:load --replace после правок завершается кодом 2 и не меняет каталог', async () => {
        await edit.execute({
            editor: editor(),
            sourceId: 'ПРГ-0001',
            command: { type: 'update-record', expectedVersion: 1, fields: { notes: 'правка' } },
        });
        const errors: string[] = [];
        const deps: CliDeps = {
            loadConfig: () => ({
                postgresUrl: 'postgresql://unused',
                openrouterBaseUrl: 'https://openrouter.test/api/v1',
                embeddingModel: MODEL,
            }),
            createSource: () =>
                new InMemoryCatalogSource({
                    programs: programsGridJson,
                    courses: coursesGridJson,
                    qualificationProjects: qualificationGridJson,
                }),
            openStore: () =>
                Promise.resolve({
                    store: new CatalogStore(db.pool),
                    readDictionaries: () => reader.readFresh(db.pool),
                    close: () => Promise.resolve(),
                }),
            createEmbeddingClient: () => embeddings,
            reportsDir: '/reports',
            now: () => new Date('2026-12-04T10:00:00.000Z'),
            writeReport: () => Promise.resolve(),
            log: () => undefined,
            error: (line) => errors.push(line),
        };
        const code = await runCatalogLoad(['--replace', '--skip-embeddings'], deps);
        expect(code).toBe(2);
        const rows = await db.client.query(`SELECT 1 FROM programs WHERE source_id = 'ПРГ-0001'`);
        expect(rows.rowCount).toBe(1);
    });
});
