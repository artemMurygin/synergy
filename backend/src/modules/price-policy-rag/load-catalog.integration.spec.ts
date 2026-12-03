import { randomUUID } from 'node:crypto';
import { catalogDictionariesFromSeed } from './domain/catalog-dictionaries';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../database/postgres/migrator';
import { ComputeEmbeddingsUseCase } from './application/use-cases/compute-embeddings.use-case';
import { LoadCatalogUseCase } from './application/use-cases/load-catalog.use-case';
import coursesGridJson from './application/fixtures/courses.grid.json';
import programsGridJson from './application/fixtures/programs.grid.json';
import qualificationGridJson from './application/fixtures/qualification.grid.json';
import { FakeEmbeddingClient, InMemoryCatalogSource } from './application/test-doubles';
import type { SourceGrid } from './domain/catalog-source';
import { CatalogNotEmptyError } from './domain/errors';
import { CatalogStore } from './infrastructure/persistence/catalog-store';

// Сквозной тест на реальной ParadeDB. Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const MODEL = 'openai/text-embedding-3-small';
const programs: SourceGrid = programsGridJson;
const courses: SourceGrid = coursesGridJson;
const qualification: SourceGrid = qualificationGridJson;

const TABLES = [
    'organisation',
    'qualification_project',
    'program_info',
    'programs',
    'program_offers',
    'offer_prices',
    'program_exams',
    'course_info',
    'courses',
    'course_offers',
    'course_prices',
    'search_documents',
] as const;

describe.skipIf(adminUrl === undefined)('Загрузка каталога: сквозная проверка', () => {
    const dbName = `catalog_load_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let pool: DatabasePool;
    let client: Client;
    let store: CatalogStore;
    let useCase: LoadCatalogUseCase;
    let embeddings: ComputeEmbeddingsUseCase;
    const fake = new FakeEmbeddingClient();

    const count = async (table: string): Promise<number> =>
        Number((await client.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
    const dictionarySnapshot = async (): Promise<string> =>
        JSON.stringify(
            (
                await client.query(
                    `SELECT 'l' AS t, id, code FROM program_levels
                     UNION ALL SELECT 'f', id, code FROM study_formats
                     UNION ALL SELECT 'b', id, code FROM admission_bases
                     UNION ALL SELECT 'k', id, code FROM course_kinds ORDER BY 1, 2`,
                )
            ).rows,
        );
    const documents = async (): Promise<string[]> =>
        (
            await client.query<{ s: string; h: string }>(
                `SELECT summary AS s, content_hash AS h FROM search_documents ORDER BY content_hash, summary`,
            )
        ).rows.map((row) => `${row.h}|${row.s}`);

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        store = new CatalogStore(pool);
        const source = new InMemoryCatalogSource({
            programs,
            courses,
            qualificationProjects: qualification,
        });
        useCase = new LoadCatalogUseCase(source, store, { embeddingModel: MODEL });
        embeddings = new ComputeEmbeddingsUseCase(store, fake);
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    let dictionariesBefore = '';
    let documentsBefore: string[] = [];

    it('load пишет в пустые таблицы: число строк равно счётчикам отчёта', async () => {
        dictionariesBefore = await dictionarySnapshot();
        const report = await useCase.execute({
            mode: 'load',
            skipEmbeddings: false,
            dictionaries: catalogDictionariesFromSeed(),
        });

        for (const table of TABLES) {
            const actual = await count(table);
            expect(actual, table).toBe(report.tables[table].written);
            expect(actual, table).toBe(report.tables[table].planned);
        }
        expect(await count('programs')).toBeGreaterThan(0);
        expect(await count('courses')).toBeGreaterThan(0);
    });

    it('эмбеддинги: у всех search_documents есть вектор и модель', async () => {
        const result = await embeddings.execute({ model: MODEL });
        expect(result.error).toBeUndefined();
        expect(result.remaining).toBe(0);
        expect(result.computed).toBe(await count('search_documents'));

        const { rows } = await client.query<{ n: string }>(
            `SELECT count(*) AS n FROM search_documents
             WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM $1`,
            [MODEL],
        );
        expect(Number(rows[0].n)).toBe(0);
        documentsBefore = await documents();
    });

    it('BM25-поиск находит курс по названию', async () => {
        const { rows: courseRows } = await client.query<{ id: string; name: string }>(
            `SELECT id, name FROM courses ORDER BY id LIMIT 1`,
        );
        const course = courseRows[0];
        const { rows } = await client.query<{ owner_id: string }>(
            `SELECT owner_id FROM search_documents
             WHERE owner_type = 'course' AND summary ||| $1`,
            [course.name],
        );
        expect(rows.map((row) => row.owner_id)).toContain(course.id);
    });

    it('второй load без --replace: CatalogNotEmptyError, данные не изменились', async () => {
        const before = await count('programs');
        await expect(
            useCase.execute({
                mode: 'load',
                skipEmbeddings: false,
                dictionaries: catalogDictionariesFromSeed(),
            }),
        ).rejects.toBeInstanceOf(CatalogNotEmptyError);
        expect(await count('programs')).toBe(before);
        expect(await documents()).toEqual(documentsBefore);
    });

    it('replace: summary и content_hash совпадают, эмбеддинги переиспользованы без вызова клиента', async () => {
        const report = await useCase.execute({
            mode: 'replace',
            skipEmbeddings: false,
            dictionaries: catalogDictionariesFromSeed(),
        });
        expect(report.embeddings?.reused).toBe(await count('search_documents'));

        const fakeAfter = new FakeEmbeddingClient();
        const result = await new ComputeEmbeddingsUseCase(store, fakeAfter).execute({
            model: MODEL,
        });
        expect(result.computed).toBe(0);
        expect(result.remaining).toBe(0);
        expect(fakeAfter.batches).toHaveLength(0);

        expect(await documents()).toEqual(documentsBefore);
        const { rows } = await client.query<{ n: string }>(
            `SELECT count(*) AS n FROM search_documents
             WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM $1`,
            [MODEL],
        );
        expect(Number(rows[0].n)).toBe(0);
    });

    it('program_exams: испытания с exam.grade11.required записаны', async () => {
        expect(await count('program_exams')).toBeGreaterThan(0);
        const { rows } = await client.query<{ n: string }>(
            `SELECT count(*) AS n FROM program_exams e
             JOIN admission_bases b ON b.id = e.admission_base_id
             WHERE b.code = 'grade11' AND e.kind = 'required' AND btrim(e.text) <> ''`,
        );
        expect(Number(rows[0].n)).toBeGreaterThan(0);
    });

    it('--replace того же источника сохраняет source_id программ и курсов', async () => {
        const ids = async (): Promise<string[]> =>
            (
                await client.query<{ s: string }>(
                    `SELECT source_id AS s FROM programs UNION ALL SELECT source_id FROM courses ORDER BY 1`,
                )
            ).rows.map((row) => row.s);
        const before = await ids();
        expect(before.length).toBeGreaterThan(0);
        expect(before.every((id) => /^(ПРГ|КРС)-/.test(id))).toBe(true);
        const examsBefore = await count('program_exams');
        await useCase.execute({
            mode: 'replace',
            skipEmbeddings: false,
            dictionaries: catalogDictionariesFromSeed(),
        });
        expect(await ids()).toEqual(before);
        expect(await count('program_exams')).toBe(examsBefore);
    });

    it('справочники не изменились', async () => {
        expect(await dictionarySnapshot()).toBe(dictionariesBefore);
    });
});
