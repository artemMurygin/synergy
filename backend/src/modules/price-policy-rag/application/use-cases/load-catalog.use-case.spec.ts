import { describe, expect, it } from 'vitest';

import type { SourceGrid } from '../../domain/catalog-source';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
} from '../../domain/catalog-dictionaries';
import { CatalogNotEmptyError, CatalogValidationFailedError } from '../../domain/errors';
import type { LoadReport } from '../../domain/load-report';
import coursesGridJson from '../fixtures/courses.grid.json';
import programsGridJson from '../fixtures/programs.grid.json';
import qualificationGridJson from '../fixtures/qualification.grid.json';
import {
    createSequentialIdGenerator,
    InMemoryCatalogSource,
    InMemoryCatalogStore,
} from '../test-doubles';
import { LoadCatalogUseCase } from './load-catalog.use-case';

const SEED = catalogDictionariesFromSeed();
const MODEL = 'openai/text-embedding-3-small';

const programs: SourceGrid = programsGridJson;
const courses: SourceGrid = coursesGridJson;
const qualification: SourceGrid = qualificationGridJson;

interface Setup {
    source: InMemoryCatalogSource;
    store: InMemoryCatalogStore;
    useCase: LoadCatalogUseCase;
}

function setup(grids = { programs, courses, qualificationProjects: qualification }): Setup {
    const source = new InMemoryCatalogSource(grids);
    const store = new InMemoryCatalogStore();
    const useCase = new LoadCatalogUseCase(source, store, {
        embeddingModel: MODEL,
        ids: createSequentialIdGenerator(),
    });
    return { source, store, useCase };
}

describe('LoadCatalogUseCase', () => {
    it('dry-run: возвращает отчёт и не вызывает writePlan', async () => {
        const { store, useCase } = setup();
        const report = await useCase.execute({
            mode: 'dry-run',
            skipEmbeddings: false,
            dictionaries: SEED,
        });

        expect(store.writeCalls).toBe(0);
        expect(report.mode).toBe('dry-run');
        expect(report.tables.programs.planned).toBeGreaterThan(0);
        expect(report.tables.programs.written).toBeNull();
        expect(report.embeddings).toBeNull();
        expect(report.errors).toEqual([]);
    });

    it('load: пишет план в пустые таблицы, written в отчёте', async () => {
        const { store, useCase } = setup();
        const report = await useCase.execute({
            mode: 'load',
            skipEmbeddings: false,
            dictionaries: SEED,
        });

        expect(store.writeCalls).toBe(1);
        expect(report.tables.programs.written).toBe(report.tables.programs.planned);
        expect(report.tables.search_documents.written).toBe(report.tables.search_documents.planned);
        expect(report.embeddings).toEqual({
            reused: 0,
            computed: 0,
            remaining: report.tables.search_documents.planned,
            totalTokens: 0,
        });
    });

    it('блокирующие ошибки: CatalogValidationFailedError с отчётом, запись не вызвана', async () => {
        // сумма выше NUMERIC(12,2) во всех колонках цены первого года, во всех строках данных
        const idRow = programs.rows[4] ?? [];
        const rows = programs.rows.map((row, index) =>
            index < 5
                ? row
                : row.map((cell, column) =>
                      idRow[column]?.value.endsWith('.price_first_year')
                          ? { value: '99999999999999', links: [] }
                          : cell,
                  ),
        );
        const { store, useCase } = setup({
            programs: { rows },
            courses,
            qualificationProjects: qualification,
        });

        const error = await useCase
            .execute({ mode: 'load', skipEmbeddings: false, dictionaries: SEED })
            .catch((e: unknown) => e);

        expect(store.writeCalls).toBe(0);
        expect(error).toBeInstanceOf(CatalogValidationFailedError);
        if (!(error instanceof CatalogValidationFailedError)) return;
        expect(error.errors.length).toBeGreaterThan(0);
        const report = error.report as LoadReport;
        expect(report.errors).toEqual(error.errors);
        expect(report.tables.programs.written).toBeNull();
    });

    it('непустые таблицы без replace: CatalogNotEmptyError пробрасывается', async () => {
        const { store, useCase } = setup();
        await useCase.execute({ mode: 'load', skipEmbeddings: false, dictionaries: SEED });

        await expect(
            useCase.execute({ mode: 'load', skipEmbeddings: false, dictionaries: SEED }),
        ).rejects.toThrow(CatalogNotEmptyError);
        expect(store.writeCalls).toBe(1);
    });

    it('replace: пишет с replace и сообщает переиспользованные эмбеддинги', async () => {
        const { source, store, useCase } = setup();
        await useCase.execute({ mode: 'load', skipEmbeddings: false, dictionaries: SEED });
        const docs = await store.findDocumentsWithoutEmbedding(MODEL);
        await store.saveEmbeddings(
            MODEL,
            docs.slice(0, 3).map((d) => ({ ...d, vector: [0.1] })),
        );

        // новый генератор: те же детерминированные id, как у стабильных ключей в реальной БД
        const again = new LoadCatalogUseCase(source, store, {
            embeddingModel: MODEL,
            ids: createSequentialIdGenerator(),
        });
        const report = await again.execute({
            mode: 'replace',
            skipEmbeddings: false,
            dictionaries: SEED,
        });

        expect(store.writeCalls).toBe(2);
        expect(report.mode).toBe('replace');
        expect(report.embeddings?.reused).toBe(3);
        expect(report.tables.programs.written).toBe(report.tables.programs.planned);
    });

    it('не обращается к эмбеддингам: computed 0 в отчёте', async () => {
        const { useCase } = setup();
        const report = await useCase.execute({
            mode: 'load',
            skipEmbeddings: true,
            dictionaries: SEED,
        });
        expect(report.embeddings?.computed ?? 0).toBe(0);
    });

    it('справочники входом: уровень вне справочника не попадает в план, есть предупреждение level', async () => {
        const { store, useCase } = setup();
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            programLevels: SEED.programLevels.filter((v) => v.code !== 'БАК'),
        });
        const report = await useCase.execute({
            mode: 'load',
            skipEmbeddings: false,
            dictionaries,
        });
        expect(store.plan?.programs.some((p) => p.levelCode === 'БАК')).toBe(false);
        expect(
            report.unrecognized.some(
                (g) => g.kind === 'level' && g.values.some((v) => v.value === 'БАК'),
            ),
        ).toBe(true);
    });

    it('справочники входом: названия попадают в документы', async () => {
        const { store, useCase } = setup();
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            programLevels: SEED.programLevels.map((v) =>
                v.code === 'БАК' ? { ...v, name: 'Бакалавр-тест' } : v,
            ),
        });
        await useCase.execute({ mode: 'load', skipEmbeddings: false, dictionaries });
        expect(
            store.plan?.searchDocuments.some((d) => d.summary.includes('Уровень: Бакалавр-тест')),
        ).toBe(true);
    });
});
