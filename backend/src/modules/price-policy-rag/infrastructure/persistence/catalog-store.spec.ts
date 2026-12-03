import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import type { CatalogPlan } from '../../domain/catalog-plan';
import { CatalogHasManualEditsError, CatalogNotEmptyError } from '../../domain/errors';
import { CatalogStore } from './catalog-store';

// Интеграционный тест: нужна PostgreSQL с vector и pg_search. Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const MODEL = 'openai/text-embedding-3-small';
const TABLES = [
    'search_documents',
    'program_exams',
    'offer_prices',
    'program_offers',
    'programs',
    'program_info',
    'qualification_project',
    'course_prices',
    'course_offers',
    'courses',
    'course_info',
    'organisation',
];

// Хеш не зависит от доменной функции: тест хранилища проверяет только сопоставление строк.
const contentHashOf = (summary: string): string =>
    createHash('sha256').update(summary).digest('hex');

const vec = (value: number): number[] => Array.from({ length: 1536 }, () => value);

interface PlanOptions {
    readonly programSummary?: string;
    readonly courseSummary?: string;
    readonly programStudyFormat?: string;
    readonly withExams?: boolean;
}

function makePlan(options: PlanOptions = {}): CatalogPlan {
    const orgId = randomUUID();
    const qpId = randomUUID();
    const infoId = randomUUID();
    const programId = randomUUID();
    const offerId = randomUUID();
    const courseInfoId = randomUUID();
    const courseId = randomUUID();
    const courseOfferId = randomUUID();
    const programSummary = options.programSummary ?? 'Программа: Информатика';
    const courseSummary = options.courseSummary ?? 'Курс: Python';
    return {
        organisations: [{ id: orgId, name: `Вуз ${orgId}`, notes: null }],
        qualificationProjects: [
            {
                id: qpId,
                faculty: null,
                name: 'Проект',
                introSpeech: null,
                price: 1000.5,
                paymentOptions: null,
                duration: null,
                presentation: null,
                curriculum: null,
                brief: null,
                notes: null,
            },
        ],
        programInfos: [
            {
                id: infoId,
                about: 'о программе',
                teachers: null,
                disciplines: null,
                practice: null,
                careers: null,
                alumni: null,
                studyProcess: null,
                graduation: null,
                teachingCareer: null,
                advantages: null,
                extra: null,
                facilities: null,
                freshmanKit: null,
                academicDegree: null,
                goals: null,
            },
        ],
        programs: [
            {
                id: programId,
                sourceId: 'ПРГ-0001',
                organisationId: orgId,
                levelCode: 'БАК',
                hasGovernmentSupport: true,
                specialization: null,
                direction: 'Информатика',
                profile: null,
                faculty: null,
                directionCode: '09.03.01',
                qualificationDiploma: null,
                qualificationProjectId: qpId,
                productPresentation: null,
                curriculum: null,
                programInfoId: infoId,
                notes: null,
            },
        ],
        programOffers: [
            {
                id: offerId,
                programId,
                studyFormatCode: options.programStudyFormat ?? 'pko',
                admissionBaseCode: 'grade11',
                duration: '4 года',
                notes: null,
            },
        ],
        offerPrices: [
            { id: randomUUID(), offerId, period: 'first_year', kind: 'standard', amount: 82404.5 },
            { id: randomUUID(), offerId, period: 'next_years', kind: 'standard', amount: 90000 },
        ],
        programExams:
            options.withExams === true
                ? [
                      {
                          id: randomUUID(),
                          programId,
                          admissionBaseCode: 'grade11',
                          kind: 'required',
                          text: 'Русский язык\nМатематика',
                      },
                      {
                          id: randomUUID(),
                          programId,
                          admissionBaseCode: null,
                          kind: 'audition',
                          text: 'Творческое испытание',
                      },
                  ]
                : [],
        courseInfos: [
            {
                id: courseInfoId,
                about: 'о курсе',
                advantages: null,
                studyProcess: null,
                disciplines: null,
                audience: null,
                practice: null,
                teachers: null,
                goals: null,
                alumni: null,
                admissionDocuments: null,
                faq: null,
            },
        ],
        courses: [
            {
                id: courseId,
                sourceIds: ['КРС-0001'],
                organisationId: orgId,
                kindCode: null,
                name: 'Python',
                direction: null,
                document: null,
                curriculum: null,
                productPresentation: null,
                courseInfoId,
                notes: null,
            },
        ],
        courseOffers: [
            {
                id: courseOfferId,
                courseId,
                tariff: 'default',
                studyFormatCode: 'course_do',
                duration: null,
                hours: 72,
                notes: null,
            },
        ],
        coursePrices: [{ id: randomUUID(), courseOfferId, kind: 'full', amount: 15000 }],
        searchDocuments: [
            {
                ownerType: 'program',
                ownerId: programId,
                summary: programSummary,
                contentHash: contentHashOf(programSummary),
            },
            {
                ownerType: 'course',
                ownerId: courseId,
                summary: courseSummary,
                contentHash: contentHashOf(courseSummary),
            },
        ],
        warnings: [],
    };
}

describe.skipIf(adminUrl === undefined)('CatalogStore', () => {
    const dbName = `catalog_store_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let pool: DatabasePool;
    let client: Client;
    let store: CatalogStore;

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
    const embeddingOf = async (hash: string): Promise<{ model: string | null; has: boolean }[]> =>
        (
            await client.query<{ model: string | null; has: boolean }>(
                `SELECT embedding_model AS model, embedding IS NOT NULL AS has
                 FROM search_documents WHERE content_hash = $1`,
                [hash],
            )
        ).rows;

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
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query(`TRUNCATE ${TABLES.join(', ')}`);
    });

    describe('writePlan без replace', () => {
        it('записывает план в пустую БД и возвращает счётчики', async () => {
            const plan = makePlan();
            const result = await store.writePlan(plan, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.written).toEqual({
                organisation: 1,
                qualification_project: 1,
                program_info: 1,
                programs: 1,
                program_offers: 1,
                offer_prices: 2,
                program_exams: 0,
                course_info: 1,
                courses: 1,
                course_offers: 1,
                course_prices: 1,
                search_documents: 2,
            });
            expect(result.reusedEmbeddings).toBe(0);
            const row = (
                await client.query<{ code: string; amount: string; base: string }>(
                    `SELECT l.code, p.direction_code AS base, o.duration AS amount
                     FROM programs p JOIN program_levels l ON l.id = p.program_level_id
                     JOIN program_offers o ON o.program_id = p.id`,
                )
            ).rows[0];
            expect(row.code).toBe('БАК');
            expect(row.amount).toBe('4 года');
            const price = await client.query<{ amount: string }>(
                `SELECT amount FROM offer_prices WHERE period = 'first_year'`,
            );
            expect(price.rows[0].amount).toBe('82404.50');
        });

        it('пишет program_exams (код базы резолвится, null без базы) и source_id', async () => {
            const plan = makePlan({ withExams: true });
            const result = await store.writePlan(plan, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.written.program_exams).toBe(2);
            const exams = (
                await client.query<{ code: string | null; kind: string; text: string }>(
                    `SELECT b.code, e.kind, e.text FROM program_exams e
                     LEFT JOIN admission_bases b ON b.id = e.admission_base_id ORDER BY e.kind`,
                )
            ).rows;
            expect(exams).toEqual([
                { code: null, kind: 'audition', text: 'Творческое испытание' },
                { code: 'grade11', kind: 'required', text: 'Русский язык\nМатематика' },
            ]);
            expect((await client.query('SELECT source_id FROM programs')).rows).toEqual([
                { source_id: 'ПРГ-0001' },
            ]);
            expect((await client.query('SELECT source_id FROM courses')).rows).toEqual([
                { source_id: 'КРС-0001' },
            ]);
        });

        it('повторный запуск без флага при непустой program_exams: CatalogNotEmptyError', async () => {
            await store.writePlan(makePlan({ withExams: true }), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const error = await store
                .writePlan(makePlan({ withExams: true }), {
                    replace: false,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                })
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(CatalogNotEmptyError);
            expect(await count('program_exams')).toBe(2);
        });

        it('replace очищает program_exams и сохраняет source_id', async () => {
            await store.writePlan(makePlan({ withExams: true }), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await store.writePlan(makePlan(), {
                replace: true,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(await count('program_exams')).toBe(0);
            expect((await client.query('SELECT source_id FROM programs')).rows).toEqual([
                { source_id: 'ПРГ-0001' },
            ]);
        });

        it('вторая запись без replace: CatalogNotEmptyError и данные не тронуты', async () => {
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const error = await store
                .writePlan(makePlan(), {
                    replace: false,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                })
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(CatalogNotEmptyError);
            expect(await count('programs')).toBe(1);
            expect(await count('organisation')).toBe(1);
        });

        it('ошибка посреди записи откатывает всё', async () => {
            const plan = makePlan();
            const broken: CatalogPlan = {
                ...plan,
                // course_offers ссылается на несуществующий курс: FK-ошибка после записи ранних таблиц
                courseOffers: plan.courseOffers.map((o) => ({ ...o, courseId: randomUUID() })),
            };
            await expect(
                store.writePlan(broken, {
                    replace: false,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                }),
            ).rejects.toThrow();
            for (const table of TABLES) expect(await count(table)).toBe(0);
        });

        it('неизвестный код справочника: ошибка и откат', async () => {
            const plan = makePlan({ programStudyFormat: 'no_such_format' });
            await expect(
                store.writePlan(plan, {
                    replace: false,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                }),
            ).rejects.toThrow(/no_such_format/);
            for (const table of TABLES) expect(await count(table)).toBe(0);
        });

        it('пишет более 1000 строк пачками', async () => {
            const plan = makePlan();
            const orgs = Array.from({ length: 2500 }, (_, i) => ({
                id: randomUUID(),
                name: `Орг ${String(i)}`,
                notes: null,
            }));
            await store.writePlan(
                { ...plan, organisations: [...plan.organisations, ...orgs] },
                { replace: false, overwriteEdits: false, embeddingModel: MODEL },
            );
            expect(await count('organisation')).toBe(2501);
        });
    });

    describe('writePlan с replace', () => {
        const seedEmbedding = async (hash: string, model: string): Promise<void> => {
            await client.query(
                `UPDATE search_documents SET embedding = $2::vector, embedding_model = $3
                 WHERE content_hash = $1`,
                [hash, `[${vec(0.5).join(',')}]`, model],
            );
        };

        it('оставляет только новый план, справочники не меняются', async () => {
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const dictsBefore = await dictionarySnapshot();
            const next = makePlan({ programSummary: 'Программа: Физика' });
            const result = await store.writePlan(next, {
                replace: true,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.written.programs).toBe(1);
            const ids = (await client.query<{ id: string }>('SELECT id FROM programs')).rows;
            expect(ids.map((r) => r.id)).toEqual([next.programs[0].id]);
            expect(await count('organisation')).toBe(1);
            expect(await count('search_documents')).toBe(2);
            expect(await dictionarySnapshot()).toBe(dictsBefore);
        });

        it('переносит эмбеддинг по прежнему хешу, новый хеш получает NULL', async () => {
            const keptHash = contentHashOf('Курс: Python');
            const oldProgramHash = contentHashOf('Программа: Информатика');
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await seedEmbedding(keptHash, MODEL);
            await seedEmbedding(oldProgramHash, MODEL);
            const next = makePlan({ programSummary: 'Программа: Физика' });
            const result = await store.writePlan(next, {
                replace: true,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.reusedEmbeddings).toBe(1);
            expect(await embeddingOf(keptHash)).toEqual([{ model: MODEL, has: true }]);
            expect(await embeddingOf(contentHashOf('Программа: Физика'))).toEqual([
                { model: null, has: false },
            ]);
            expect(await embeddingOf(oldProgramHash)).toEqual([]);
        });

        it('не переносит эмбеддинг другой модели', async () => {
            const hash = contentHashOf('Курс: Python');
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await seedEmbedding(hash, 'other/model');
            const result = await store.writePlan(makePlan(), {
                replace: true,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.reusedEmbeddings).toBe(0);
            expect(await embeddingOf(hash)).toEqual([{ model: null, has: false }]);
        });

        it('ошибка при replace откатывает TRUNCATE', async () => {
            const original = makePlan();
            await store.writePlan(original, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const next = makePlan({ programStudyFormat: 'no_such_format' });
            await expect(
                store.writePlan(next, {
                    replace: true,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                }),
            ).rejects.toThrow();
            const ids = (await client.query<{ id: string }>('SELECT id FROM programs')).rows;
            expect(ids.map((r) => r.id)).toEqual([original.programs[0].id]);
        });
    });

    describe('writePlan с replace: отметки редактора', () => {
        const mark = async (type: string, key: string): Promise<void> => {
            await client.query(
                `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at)
                 VALUES ($1, $2, 2, now())`,
                [type, key],
            );
        };
        const markTypes = async (): Promise<string[]> =>
            (
                await client.query<{ entity_type: string }>(
                    'SELECT entity_type FROM catalog_editor_marks ORDER BY 1',
                )
            ).rows.map((r) => r.entity_type);

        beforeEach(async () => {
            await client.query('DELETE FROM catalog_editor_marks');
        });

        it('отметки записей без флага: CatalogHasManualEditsError(count), каталог не изменён', async () => {
            const original = makePlan();
            await store.writePlan(original, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await mark('program', 'ПРГ-0001');
            await mark('organisation', randomUUID());
            await mark('study_format', 'pko');
            const error = await store
                .writePlan(makePlan(), {
                    replace: true,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                })
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(CatalogHasManualEditsError);
            expect((error as CatalogHasManualEditsError).count).toBe(2);
            const ids = (await client.query<{ id: string }>('SELECT id FROM programs')).rows;
            expect(ids.map((r) => r.id)).toEqual([original.programs[0].id]);
            expect(await markTypes()).toEqual(['organisation', 'program', 'study_format']);
        });

        it('с флагом: перезаливка проходит, отметки записей очищены, справочные остались', async () => {
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            for (const type of ['program', 'course', 'organisation', 'qualification_project']) {
                await mark(type, `k-${type}`);
            }
            await mark('program_level', 'БАК');
            await mark('course_kind', 'x');
            const next = makePlan({ programSummary: 'Программа: Физика' });
            const result = await store.writePlan(next, {
                replace: true,
                overwriteEdits: true,
                embeddingModel: MODEL,
            });
            expect(result.written.programs).toBe(1);
            expect(await markTypes()).toEqual(['course_kind', 'program_level']);
        });

        it('только отметки справочников: перезаливка проходит без флага, отметки остаются', async () => {
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await mark('study_format', 'pko');
            await mark('admission_base', 'x');
            const result = await store.writePlan(makePlan(), {
                replace: true,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            expect(result.written.programs).toBe(1);
            expect(await markTypes()).toEqual(['admission_base', 'study_format']);
        });

        it('без таблицы catalog_editor_marks: как раньше', async () => {
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            await client.query(
                'ALTER TABLE catalog_editor_marks RENAME TO catalog_editor_marks_off',
            );
            try {
                const result = await store.writePlan(makePlan(), {
                    replace: true,
                    overwriteEdits: false,
                    embeddingModel: MODEL,
                });
                expect(result.written.programs).toBe(1);
                await store.writePlan(makePlan(), {
                    replace: true,
                    overwriteEdits: true,
                    embeddingModel: MODEL,
                });
            } finally {
                await client.query(
                    'ALTER TABLE catalog_editor_marks_off RENAME TO catalog_editor_marks',
                );
            }
        });
    });

    describe('эмбеддинги', () => {
        it('findDocumentsWithoutEmbedding: без вектора или с другой моделью, по (owner_type, owner_id)', async () => {
            const plan = makePlan();
            await store.writePlan(plan, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const docs = await store.findDocumentsWithoutEmbedding(MODEL);
            expect(docs).toHaveLength(2);
            expect(docs.map((d) => d.ownerType)).toEqual(['course', 'program']);
            expect(docs[0].summary).toBe('Курс: Python');
            expect(docs[0].contentHash).toBe(contentHashOf('Курс: Python'));

            await store.saveEmbeddings(MODEL, [
                {
                    ownerType: 'course',
                    ownerId: plan.courses[0].id,
                    contentHash: contentHashOf('Курс: Python'),
                    vector: vec(0.1),
                },
            ]);
            expect(
                (await store.findDocumentsWithoutEmbedding(MODEL)).map((d) => d.ownerType),
            ).toEqual(['program']);
            expect(await store.findDocumentsWithoutEmbedding('other/model')).toHaveLength(2);
        });

        it('saveEmbeddings пишет вектор и модель, возвращает число обновлённых', async () => {
            const plan = makePlan();
            await store.writePlan(plan, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const updated = await store.saveEmbeddings(
                MODEL,
                plan.searchDocuments.map((d) => ({
                    ownerType: d.ownerType,
                    ownerId: d.ownerId,
                    contentHash: d.contentHash,
                    vector: vec(0.25),
                })),
            );
            expect(updated).toBe(2);
            const rows = await client.query<{ model: string; dims: number }>(
                `SELECT embedding_model AS model, vector_dims(embedding) AS dims FROM search_documents`,
            );
            expect(rows.rows.every((r) => r.model === MODEL && r.dims === 1536)).toBe(true);
        });

        it('saveEmbeddings не трогает документ со сменившимся хешем', async () => {
            const plan = makePlan();
            await store.writePlan(plan, {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const [program, course] = [plan.searchDocuments[0], plan.searchDocuments[1]];
            const updated = await store.saveEmbeddings(MODEL, [
                {
                    ownerType: program.ownerType,
                    ownerId: program.ownerId,
                    contentHash: 'stale-hash',
                    vector: vec(0.3),
                },
                {
                    ownerType: course.ownerType,
                    ownerId: course.ownerId,
                    contentHash: course.contentHash,
                    vector: vec(0.3),
                },
            ]);
            expect(updated).toBe(1);
            expect(await embeddingOf(program.contentHash)).toEqual([{ model: null, has: false }]);
        });

        it('saveEmbeddings с пустым списком возвращает 0', async () => {
            expect(await store.saveEmbeddings(MODEL, [])).toBe(0);
        });

        it('countCatalogRows считает 12 таблиц', async () => {
            const empty = await store.countCatalogRows();
            expect(Object.values(empty).every((n) => n === 0)).toBe(true);
            expect(Object.keys(empty)).toHaveLength(12);
            await store.writePlan(makePlan(), {
                replace: false,
                overwriteEdits: false,
                embeddingModel: MODEL,
            });
            const counts = await store.countCatalogRows();
            expect(counts.offer_prices).toBe(2);
            expect(counts.search_documents).toBe(2);
        });
    });
});
