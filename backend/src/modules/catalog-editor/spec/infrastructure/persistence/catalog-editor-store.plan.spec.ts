import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CatalogPlan } from '../../../../price-policy-rag/domain/catalog-plan';
import {
    buildSearchDocuments,
    contentHashOf,
    type SearchDocumentDraft,
} from '../../../../price-policy-rag/domain/search-document';
import { CatalogStore } from '../../../../price-policy-rag/infrastructure/persistence/catalog-store';
import {
    createTestDb,
    hasDb,
    seedCatalog,
    type SeededCatalog,
    type TestDb,
} from './catalog-editor-db.fixtures';

const emptyProgramInfo = {
    about: null,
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
};
const emptyCourseInfo = {
    about: null,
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
};

/** Фикстурный план: две программы (полная и минимальная) и два курса с тарифами. */
function fixturePlan(): CatalogPlan {
    const orgId = randomUUID();
    const infoId = randomUUID();
    const p1 = randomUUID();
    const p2 = randomUUID();
    const o1 = randomUUID();
    const o2 = randomUUID();
    const o3 = randomUUID();
    const cInfo = randomUUID();
    const c1 = randomUUID();
    const c2 = randomUUID();
    const co1 = randomUUID();
    const co2 = randomUUID();
    const co3 = randomUUID();
    return {
        organisations: [{ id: orgId, name: 'Московский вуз', notes: null }],
        qualificationProjects: [],
        programInfos: [
            {
                id: infoId,
                ...emptyProgramInfo,
                about: 'Подробно о программе',
                disciplines: 'Психология\nСтатистика',
                academicDegree: 'бакалавр',
                goals: 'цели',
            },
        ],
        programs: [
            {
                id: p1,
                sourceId: 'ПРГ-0001',
                organisationId: orgId,
                levelCode: 'БАК',
                hasGovernmentSupport: true,
                specialization: 'Клиническая психология',
                direction: 'Психология',
                profile: 'Консультирование',
                faculty: 'Факультет психологии',
                directionCode: '37.03.01',
                qualificationDiploma: 'Психолог',
                qualificationProjectId: null,
                productPresentation: null,
                curriculum: null,
                programInfoId: infoId,
                notes: null,
            },
            {
                id: p2,
                sourceId: 'ПРГ-0002',
                organisationId: null,
                levelCode: null,
                hasGovernmentSupport: false,
                specialization: null,
                direction: 'Экономика',
                profile: null,
                faculty: null,
                directionCode: null,
                qualificationDiploma: null,
                qualificationProjectId: null,
                productPresentation: null,
                curriculum: null,
                programInfoId: null,
                notes: null,
            },
        ],
        programOffers: [
            {
                id: o1,
                programId: p1,
                studyFormatCode: 'pko_online',
                admissionBaseCode: null,
                duration: '4 года',
                notes: null,
            },
            {
                id: o2,
                programId: p1,
                studyFormatCode: 'pko',
                admissionBaseCode: 'grade11',
                duration: '4 года',
                notes: null,
            },
            {
                id: o3,
                programId: p2,
                studyFormatCode: 'pko',
                admissionBaseCode: null,
                duration: null,
                notes: null,
            },
        ],
        offerPrices: [
            {
                id: randomUUID(),
                offerId: o1,
                period: 'first_year',
                kind: 'standard',
                amount: 82404.5,
            },
            {
                id: randomUUID(),
                offerId: o1,
                period: 'next_years',
                kind: 'job_guarantee',
                amount: 120000,
            },
            {
                id: randomUUID(),
                offerId: o2,
                period: 'first_year',
                kind: 'standard',
                amount: 99000,
            },
        ],
        programExams: [
            {
                id: randomUUID(),
                programId: p1,
                admissionBaseCode: 'grade11',
                kind: 'required',
                text: 'Русский язык\nМатематика',
            },
            {
                id: randomUUID(),
                programId: p1,
                admissionBaseCode: null,
                kind: 'audition',
                text: 'Творческий конкурс',
            },
        ],
        courseInfos: [{ id: cInfo, ...emptyCourseInfo, about: 'О курсе', faq: 'Вопрос-ответ' }],
        courses: [
            {
                id: c1,
                sourceIds: ['КРС-0001'],
                organisationId: orgId,
                kindCode: 'ДПО',
                name: 'Python',
                direction: 'IT',
                document: 'Удостоверение',
                curriculum: null,
                productPresentation: null,
                courseInfoId: cInfo,
                notes: null,
            },
            {
                id: c2,
                sourceIds: ['КРС-0002'],
                organisationId: null,
                kindCode: null,
                name: 'Бухучёт',
                direction: null,
                document: null,
                curriculum: null,
                productPresentation: null,
                courseInfoId: null,
                notes: null,
            },
        ],
        courseOffers: [
            {
                id: co1,
                courseId: c1,
                tariff: 'default',
                studyFormatCode: 'course_do',
                duration: '3 месяца',
                hours: 72,
                notes: null,
            },
            {
                id: co2,
                courseId: c1,
                tariff: 'premium',
                studyFormatCode: 'course_do',
                duration: '3 месяца',
                hours: 100,
                notes: null,
            },
            {
                id: co3,
                courseId: c2,
                tariff: 'basic',
                studyFormatCode: null,
                duration: null,
                hours: null,
                notes: null,
            },
        ],
        coursePrices: [
            { id: randomUUID(), courseOfferId: co1, kind: 'full', amount: 15000.5 },
            { id: randomUUID(), courseOfferId: co1, kind: 'installment', amount: 2500 },
            { id: randomUUID(), courseOfferId: co2, kind: 'full', amount: 30000 },
        ],
        searchDocuments: [],
        warnings: [],
    };
}

describe.skipIf(!hasDb)('CatalogEditorStore: loadRecordPlan и upsertSearchDocument', () => {
    let db: TestDb;
    let seed: SeededCatalog;

    beforeAll(async () => {
        db = await createTestDb('ce_store_plan');
    }, 120_000);
    afterAll(async () => {
        await db.close();
    });

    describe('эквивалентность с документами загрузчика (D6)', () => {
        it('buildSearchDocuments(loadRecordPlan) совпадает с документом после writePlan', async () => {
            await seedCatalog(db.client);
            const dictionaries = await db.reader.readFresh(db.pool);
            const base = fixturePlan();
            const plan: CatalogPlan = {
                ...base,
                searchDocuments: buildSearchDocuments(base, dictionaries),
            };
            await new CatalogStore(db.pool).writePlan(plan, {
                replace: true,
                overwriteEdits: true,
                embeddingModel: 'm',
            });

            const records = [
                ...plan.programs.map((p) => ({ type: 'program' as const, id: p.id })),
                ...plan.courses.map((c) => ({ type: 'course' as const, id: c.id })),
            ];
            expect(records).toHaveLength(4);
            for (const record of records) {
                const stored = (
                    await db.client.query<{ summary: string; content_hash: string }>(
                        `SELECT summary, content_hash FROM search_documents
                         WHERE owner_type = $1 AND owner_id = $2`,
                        [record.type, record.id],
                    )
                ).rows[0];
                const built = await db.store.inTransaction(async (tx) => {
                    const miniPlan = await tx.loadRecordPlan(record.type, record.id);
                    return buildSearchDocuments(miniPlan, await tx.readDictionaries());
                });
                expect(built).toHaveLength(1);
                expect(built[0].summary).toBe(stored.summary);
                expect(built[0].contentHash).toBe(stored.content_hash);
            }
        });

        it('неизвестный владелец даёт пустой план', async () => {
            const plan = await db.store.inTransaction((tx) =>
                tx.loadRecordPlan('program', randomUUID()),
            );
            expect(plan.programs).toEqual([]);
            expect(plan.courses).toEqual([]);
        });
    });

    describe('upsertSearchDocument', () => {
        beforeEach(async () => {
            seed = await seedCatalog(db.client);
        });

        const draft = (summary: string): SearchDocumentDraft => ({
            ownerType: 'program',
            ownerId: '',
            summary,
            contentHash: contentHashOf(summary),
        });
        const upsert = (summary: string): Promise<{ isContentChanged: boolean }> =>
            db.store.inTransaction((tx) =>
                tx.upsertSearchDocument({ ...draft(summary), ownerId: seed.programId }),
            );
        const row = async (): Promise<
            {
                summary: string;
                content_hash: string;
                has_embedding: boolean;
                model: string | null;
            }[]
        > =>
            (
                await db.client.query<{
                    summary: string;
                    content_hash: string;
                    has_embedding: boolean;
                    model: string | null;
                }>(
                    `SELECT summary, content_hash, embedding IS NOT NULL AS has_embedding,
                            embedding_model AS model
                     FROM search_documents WHERE owner_id = $1`,
                    [seed.programId],
                )
            ).rows;

        it('вставляет документ, если его нет', async () => {
            expect(await upsert('Программа: А')).toEqual({ isContentChanged: true });
            const rows = await row();
            expect(rows).toHaveLength(1);
            expect(rows[0]).toMatchObject({
                summary: 'Программа: А',
                content_hash: contentHashOf('Программа: А'),
                has_embedding: false,
            });
        });

        it('при том же хеше ничего не меняет и не трогает эмбеддинг', async () => {
            await upsert('Программа: А');
            await db.client.query(
                `UPDATE search_documents SET embedding = array_fill(0.1::real, ARRAY[1536])::vector,
                        embedding_model = 'm' WHERE owner_id = $1`,
                [seed.programId],
            );
            expect(await upsert('Программа: А')).toEqual({ isContentChanged: false });
            expect((await row())[0]).toMatchObject({ has_embedding: true, model: 'm' });
        });

        it('при смене хеша обновляет summary и content_hash и сбрасывает эмбеддинг', async () => {
            await upsert('Программа: А');
            await db.client.query(
                `UPDATE search_documents SET embedding = array_fill(0.1::real, ARRAY[1536])::vector,
                        embedding_model = 'm' WHERE owner_id = $1`,
                [seed.programId],
            );
            expect(await upsert('Программа: Б')).toEqual({ isContentChanged: true });
            expect((await row())[0]).toMatchObject({
                summary: 'Программа: Б',
                content_hash: contentHashOf('Программа: Б'),
                has_embedding: false,
                model: null,
            });
            expect(await row()).toHaveLength(1);
        });
    });
});
