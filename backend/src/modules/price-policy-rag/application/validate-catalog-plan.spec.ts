import { describe, expect, it } from 'vitest';

import type { CatalogPlan } from '../domain/catalog-plan';
import { catalogDictionariesFromSeed } from '../domain/catalog-dictionaries';
import { createCatalogDictionaries } from '../domain/catalog-dictionaries';
import { validateCatalogPlan as validateWith } from './validate-catalog-plan';

const SEED = catalogDictionariesFromSeed();
function validateCatalogPlan(
    plan: CatalogPlan,
    dictionaries = SEED,
): ReturnType<typeof validateWith> {
    return validateWith(plan, dictionaries);
}

function basePlan(): CatalogPlan {
    return {
        organisations: [{ id: 'o1', name: 'Синергия', notes: null }],
        qualificationProjects: [
            {
                id: 'q1',
                faculty: 'Экономика',
                name: 'Проект',
                introSpeech: null,
                price: 1000,
                paymentOptions: null,
                duration: null,
                presentation: null,
                curriculum: null,
                brief: null,
                notes: null,
            },
        ],
        programInfos: [],
        programs: [
            {
                id: 'p1',
                sourceId: 'ПРГ-0001',
                organisationId: 'o1',
                levelCode: 'БАК',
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
                id: 'po1',
                programId: 'p1',
                studyFormatCode: 'pko',
                admissionBaseCode: 'grade11',
                duration: null,
                notes: null,
            },
        ],
        offerPrices: [
            { id: 'op1', offerId: 'po1', period: 'first_year', kind: 'standard', amount: 100 },
        ],
        programExams: [],
        courseInfos: [],
        courses: [
            {
                id: 'c1',
                sourceIds: ['КРС-0001', 'КРС-0002'],
                organisationId: 'o1',
                kindCode: 'ПК',
                name: 'Курс',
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
                id: 'co1',
                courseId: 'c1',
                tariff: 'basic',
                studyFormatCode: 'course_online',
                duration: null,
                hours: 10,
                notes: null,
            },
        ],
        coursePrices: [{ id: 'cp1', courseOfferId: 'co1', kind: 'full', amount: 500 }],
        searchDocuments: [
            { ownerType: 'program', ownerId: 'p1', summary: 'Программа: X', contentHash: 'h1' },
            { ownerType: 'course', ownerId: 'c1', summary: 'Курс: X', contentHash: 'h2' },
        ],
        warnings: [{ kind: 'price', value: '15 000-60 000', sourceIds: ['КРС-0009'] }],
    };
}

function rules(plan: CatalogPlan): string[] {
    return validateCatalogPlan(plan).errors.map((error) => error.rule);
}

describe('validateCatalogPlan', () => {
    it('корректный план: ошибок нет, предупреждения берутся из плана', () => {
        const result = validateCatalogPlan(basePlan());
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual(basePlan().warnings);
    });

    it('сценарий «Дубль варианта»: два варианта курса с тем же тарифом и формой дают ошибку с ID строк', () => {
        const plan = basePlan();
        const duplicate = { ...plan.courseOffers[0], id: 'co2' };
        const result = validateCatalogPlan({
            ...plan,
            courseOffers: [...plan.courseOffers, duplicate],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({
                rule: 'duplicate-course-offer',
                sourceIds: ['КРС-0001', 'КРС-0002'],
            }),
        ]);
    });

    it('курс: тариф с пустой формой дважды — тоже дубль (NULLS NOT DISTINCT)', () => {
        const plan = basePlan();
        const offer = { ...plan.courseOffers[0], studyFormatCode: null };
        expect(rules({ ...plan, courseOffers: [offer, { ...offer, id: 'co2' }] })).toContain(
            'duplicate-course-offer',
        );
    });

    it('пустое название курса', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            courses: [{ ...plan.courses[0], name: '  ' }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'empty-name', sourceIds: ['КРС-0001', 'КРС-0002'] }),
        ]);
    });

    it('пустое название проекта и организации', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            organisations: [{ id: 'o1', name: '', notes: null }],
            qualificationProjects: [{ ...plan.qualificationProjects[0], name: '' }],
        });
        expect(result.errors.map((error) => error.rule)).toEqual(['empty-name', 'empty-name']);
    });

    it.each([
        ['отрицательная', -1],
        ['не конечная', Number.POSITIVE_INFINITY],
        ['NaN', Number.NaN],
        ['больше NUMERIC(12,2)', 10_000_000_000],
    ])('цена программы: %s', (_name, amount) => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            offerPrices: [{ ...plan.offerPrices[0], amount }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'amount-range', sourceIds: ['ПРГ-0001'] }),
        ]);
    });

    it('границы суммы допустимы: 0 и 9 999 999 999.99', () => {
        const plan = basePlan();
        expect(
            rules({
                ...plan,
                offerPrices: [{ ...plan.offerPrices[0], amount: 0 }],
                coursePrices: [{ ...plan.coursePrices[0], amount: 9_999_999_999.99 }],
            }),
        ).toEqual([]);
    });

    it('цена курса и проекта вне диапазона', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            coursePrices: [{ ...plan.coursePrices[0], amount: -5 }],
            qualificationProjects: [{ ...plan.qualificationProjects[0], price: -5 }],
        });
        expect(result.errors.map((error) => error.rule)).toEqual(['amount-range', 'amount-range']);
        expect(result.errors[1].sourceIds).toEqual(['КРС-0001', 'КРС-0002']);
    });

    it.each([0, -3, 1.5, Number.NaN])('часы курса %s — ошибка', (hours) => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            courseOffers: [{ ...plan.courseOffers[0], hours }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'hours', sourceIds: ['КРС-0001', 'КРС-0002'] }),
        ]);
    });

    it('дубль организации по названию', () => {
        const plan = basePlan();
        expect(
            rules({
                ...plan,
                organisations: [...plan.organisations, { id: 'o2', name: 'Синергия', notes: null }],
            }),
        ).toEqual(['duplicate-organisation']);
    });

    it('дубль проекта по (факультет, название), в том числе с пустым факультетом', () => {
        const plan = basePlan();
        const project = { ...plan.qualificationProjects[0], faculty: null };
        expect(
            rules({
                ...plan,
                qualificationProjects: [project, { ...project, id: 'q2' }],
            }),
        ).toEqual(['duplicate-qualification-project']);
    });

    it('один проект с тем же названием на другом факультете — не дубль', () => {
        const plan = basePlan();
        expect(
            rules({
                ...plan,
                qualificationProjects: [
                    plan.qualificationProjects[0],
                    { ...plan.qualificationProjects[0], id: 'q2', faculty: 'Право' },
                ],
            }),
        ).toEqual([]);
    });

    it('дубль варианта программы (форма, база) с ID строки программы', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            programOffers: [...plan.programOffers, { ...plan.programOffers[0], id: 'po2' }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'duplicate-program-offer', sourceIds: ['ПРГ-0001'] }),
        ]);
    });

    it('дубль цены варианта программы (период, вид)', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            offerPrices: [...plan.offerPrices, { ...plan.offerPrices[0], id: 'op2' }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'duplicate-offer-price', sourceIds: ['ПРГ-0001'] }),
        ]);
    });

    it('дубль цены варианта курса по виду', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            coursePrices: [...plan.coursePrices, { ...plan.coursePrices[0], id: 'cp2' }],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({
                rule: 'duplicate-course-price',
                sourceIds: ['КРС-0001', 'КРС-0002'],
            }),
        ]);
    });

    it.each([
        [
            'уровень',
            (p: CatalogPlan) => ({ ...p, programs: [{ ...p.programs[0], levelCode: 'XXX' }] }),
        ],
        [
            'форма программы',
            (p: CatalogPlan) => ({
                ...p,
                programOffers: [{ ...p.programOffers[0], studyFormatCode: 'nope' }],
            }),
        ],
        [
            'база',
            (p: CatalogPlan) => ({
                ...p,
                programOffers: [{ ...p.programOffers[0], admissionBaseCode: 'nope' }],
            }),
        ],
        [
            'вид курса',
            (p: CatalogPlan) => ({ ...p, courses: [{ ...p.courses[0], kindCode: 'nope' }] }),
        ],
        [
            'форма курса',
            (p: CatalogPlan) => ({
                ...p,
                courseOffers: [{ ...p.courseOffers[0], studyFormatCode: 'nope' }],
            }),
        ],
    ])('код справочника вне seed: %s', (_name, mutate) => {
        const result = validateCatalogPlan(mutate(basePlan()));
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'unknown-dictionary-code' }),
        ]);
        expect(result.errors[0].sourceIds.length).toBeGreaterThan(0);
    });

    it('пустой summary — ошибка с ID строки владельца', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            searchDocuments: [
                { ...plan.searchDocuments[0], summary: '  \n' },
                plan.searchDocuments[1],
            ],
        });
        expect(result.errors).toEqual([
            expect.objectContaining({ rule: 'empty-summary', sourceIds: ['ПРГ-0001'] }),
        ]);
    });

    it('собирает все нарушения сразу, а не первое', () => {
        const plan = basePlan();
        const result = validateCatalogPlan({
            ...plan,
            offerPrices: [{ ...plan.offerPrices[0], amount: -1 }],
            courses: [{ ...plan.courses[0], name: '' }],
        });
        expect(result.errors.map((error) => error.rule).sort()).toEqual([
            'amount-range',
            'empty-name',
        ]);
    });

    describe('ID источника (source_id)', () => {
        it('программа без ID источника — ошибка', () => {
            const plan = basePlan();
            expect(
                rules({ ...plan, programs: [{ ...plan.programs[0], sourceId: '  ' }] }),
            ).toContain('missing-source-id');
        });

        it('курс без ID источника — ошибка', () => {
            const plan = basePlan();
            expect(rules({ ...plan, courses: [{ ...plan.courses[0], sourceIds: [] }] })).toContain(
                'missing-source-id',
            );
            expect(
                rules({ ...plan, courses: [{ ...plan.courses[0], sourceIds: [''] }] }),
            ).toContain('missing-source-id');
        });

        it('дубль source_id среди программ — ошибка с ID строки', () => {
            const plan = basePlan();
            const result = validateCatalogPlan({
                ...plan,
                programs: [plan.programs[0], { ...plan.programs[0], id: 'p2' }],
            });
            const error = result.errors.find((item) => item.rule === 'duplicate-source-id');
            expect(error?.sourceIds).toEqual(['ПРГ-0001']);
        });

        it('дубль source_id среди курсов считается по первому ID группы', () => {
            const plan = basePlan();
            const other = { ...plan.courses[0], id: 'c2', sourceIds: ['КРС-0001', 'КРС-0009'] };
            expect(rules({ ...plan, courses: [plan.courses[0], other] })).toContain(
                'duplicate-source-id',
            );
        });

        it('вторая строка склеенного курса не конфликтует с другим курсом', () => {
            const plan = basePlan();
            const other = { ...plan.courses[0], id: 'c2', sourceIds: ['КРС-0002'] };
            expect(rules({ ...plan, courses: [plan.courses[0], other] })).not.toContain(
                'duplicate-source-id',
            );
        });

        it('одинаковый ID у программы и курса не считается дублем', () => {
            const plan = basePlan();
            const course = { ...plan.courses[0], sourceIds: ['ПРГ-0001'] };
            expect(rules({ ...plan, courses: [course] })).not.toContain('duplicate-source-id');
        });
    });
});

describe('validateCatalogPlan: коды из переданных справочников', () => {
    it('уровень, удалённый из справочника, даёт unknown-dictionary-code', () => {
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            programLevels: SEED.programLevels.filter((v) => v.code !== 'БАК'),
        });
        const result = validateCatalogPlan(basePlan(), dictionaries);
        expect(result.errors.map((e) => e.rule)).toContain('unknown-dictionary-code');
    });

    it('код, добавленный в справочник, допустим', () => {
        const plan = basePlan();
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            programLevels: [
                ...SEED.programLevels.filter((v) => v.code !== 'БАК'),
                { id: 99, code: 'БАК', name: 'Бак', sortOrder: 99 },
            ],
        });
        expect(validateCatalogPlan(plan, dictionaries).errors).toEqual([]);
    });
});
