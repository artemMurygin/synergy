import { describe, expect, it } from 'vitest';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
} from '../domain/catalog-dictionaries';

import type { SourceCell, SourceRecord } from '../domain/catalog-source';
import coursesGridJson from './fixtures/courses.grid.json';
import { glueShortCourses, type CourseGroup } from './glue-short-courses';
import { mapCourses, type CoursesPart } from './map-courses';
import { OrganisationRegistry } from './organisation-registry';
import { parseSheet } from './parse-sheet';
import { COURSES_SHEET } from './sheet-specs';
import { createSequentialIdGenerator } from './test-doubles';
import { validateCatalogPlan } from './validate-catalog-plan';

const REGISTRY = '1b-10-short-courses';

function cell(value: string, links: SourceCell['links'] = []): SourceCell {
    return { value, links };
}

function record(
    sourceId: string,
    fields: Record<string, string | SourceCell>,
    labels: Record<string, string> = {},
): SourceRecord {
    const cells = new Map(
        Object.entries({ 'service.batch': '', 'product.name': 'Курс', ...fields }).map(
            ([fieldId, value]) =>
                [fieldId, typeof value === 'string' ? cell(value) : value] as const,
        ),
    );
    return { sourceId, cells, labels: new Map(Object.entries(labels)) };
}

const SEED = catalogDictionariesFromSeed();

function single(row: SourceRecord): CourseGroup[] {
    return [{ records: [row] }];
}

function run(groups: readonly CourseGroup[]): {
    part: CoursesPart;
    organisations: OrganisationRegistry;
} {
    const ids = createSequentialIdGenerator();
    const organisations = new OrganisationRegistry(ids);
    const part = mapCourses(groups, organisations, ids, SEED);
    return { part, organisations };
}

describe('mapCourses: курс, course_info, notes', () => {
    it('переносит поля курса и организацию через реестр', () => {
        const { part, organisations } = run(
            single(
                record('КРС-0001', {
                    'product.name': ' Python с нуля ',
                    'product.holder': 'Синергия',
                    'product.kind': 'ПК',
                    'product.direction': 'IT',
                    'product.document': 'Удостоверение',
                    'product.material.curriculum': cell('Учебный план', [
                        { text: '#', url: 'https://x/up' },
                    ]),
                    'product.material': cell('Презентация', [{ text: '#', url: 'https://x/pres' }]),
                }),
            ),
        );
        const course = part.courses[0];
        expect(part.courses).toHaveLength(1);
        expect(course).toMatchObject({
            name: 'Python с нуля',
            kindCode: 'ПК',
            direction: 'IT',
            document: 'Удостоверение',
            curriculum: 'https://x/up',
            productPresentation: 'https://x/pres',
            sourceIds: ['КРС-0001'],
        });
        expect(course.organisationId).toBe(organisations.idOf('Синергия'));
        expect(organisations.rows().map((row) => row.name)).toEqual(['Синергия']);
    });

    it('пустой держатель даёт organisationId = null, организация не создаётся', () => {
        const { part, organisations } = run(single(record('КРС-0001', { 'product.holder': '-' })));
        expect(part.courses[0]?.organisationId).toBeNull();
        expect(organisations.rows()).toEqual([]);
    });

    it('вид курса: МВА -> MBA, неизвестный -> null, notes и предупреждение', () => {
        const mba = run(single(record('КРС-0001', { 'product.kind': 'МВА' })));
        expect(mba.part.courses[0]?.kindCode).toBe('MBA');

        const unknown = run(
            single(record('КРС-0002', { 'product.kind': 'Странный' }, { 'product.kind': 'Вид' })),
        );
        expect(unknown.part.courses[0]?.kindCode).toBeNull();
        expect(unknown.part.courses[0]?.notes).toContain('Вид: Странный');
        expect(unknown.part.warnings).toContainEqual({
            kind: 'course_kind',
            value: 'Странный',
            sourceIds: ['КРС-0002'],
        });
    });

    it('course_info: about = описание + о курсе + акцент через пустую строку', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.description': 'Описание',
                    'content.about': '',
                    'content.accent': 'Акцент',
                    'content.advantages': 'Плюсы',
                    'product.material.utp': cell('УТП', [{ text: 'УТП', url: 'https://x/utp' }]),
                    'content.format_details': 'Как учимся',
                    'content.result': 'Результат',
                    'content.faq': 'Вопросы',
                }),
            ),
        );
        const info = part.courseInfos[0];
        expect(part.courseInfos).toHaveLength(1);
        expect(info).toMatchObject({
            about: 'Описание\n\nАкцент',
            advantages: 'Плюсы\n\nУТП: https://x/utp',
            studyProcess: 'Как учимся',
            goals: 'Результат',
            faq: 'Вопросы',
            disciplines: null,
        });
        expect(part.courses[0]?.courseInfoId).toBe(info.id);
    });

    it('без разделов описания course_info не создаётся', () => {
        const { part } = run(single(record('КРС-0001', { 'product.description': '-' })));
        expect(part.courseInfos).toEqual([]);
        expect(part.courses[0]?.courseInfoId).toBeNull();
    });

    it('notes: колонки в порядке листа, подпись из шапки, ссылки по правилу 9', () => {
        const { part } = run(
            single(
                record(
                    'КРС-0001',
                    {
                        'product.installment_max_term': '12 мес.',
                        'product.promo': '',
                        'product.schedule': 'Пн-Пт',
                        'product.material.site': cell('Сайт', [{ text: '#', url: 'https://x/s' }]),
                        'product.crm_name': 'не переносим',
                    },
                    {
                        'product.installment_max_term': 'Макс. срок рассрочки',
                        'product.schedule': 'График',
                        'product.material.site': 'Ссылка на сайт',
                    },
                ),
            ),
        );
        expect(part.courses[0]?.notes).toBe(
            'Макс. срок рассрочки: 12 мес.\nГрафик: Пн-Пт\nСсылка на сайт: https://x/s',
        );
    });

    it('без значений notes = null', () => {
        const { part } = run(single(record('КРС-0001', {})));
        expect(part.courses[0]?.notes).toBeNull();
    });
});

describe('mapCourses: склеенная группа (D6)', () => {
    function registryRow(id: string, fields: Record<string, string>): SourceRecord {
        return record(
            id,
            {
                'service.batch': REGISTRY,
                'product.price': '1000',
                'product.duration': '3 мес.',
                ...fields,
            },
            { 'product.schedule': 'График' },
        );
    }

    it('одно название — один курс; разные значения через «; », без повторов', () => {
        const groups = glueShortCourses([
            registryRow('КРС-0001', {
                'product.direction': 'Бакалавриат',
                'product.document': 'А',
            }),
            registryRow('КРС-0002', {
                'product.direction': 'Магистратура',
                'product.document': 'А',
            }),
            registryRow('КРС-0003', { 'product.direction': 'Бакалавриат' }),
        ]).groups;
        const { part } = run(groups);
        expect(part.courses).toHaveLength(1);
        expect(part.courses[0]).toMatchObject({
            direction: 'Бакалавриат; Магистратура',
            document: 'А',
            sourceIds: ['КРС-0001', 'КРС-0002', 'КРС-0003'],
        });
    });

    it('разделы course_info объединяются через пустую строку без повторов', () => {
        const groups = glueShortCourses([
            registryRow('КРС-0001', { 'product.description': 'Один', 'content.advantages': 'П' }),
            registryRow('КРС-0002', { 'product.description': 'Два', 'content.advantages': 'П' }),
        ]).groups;
        const { part } = run(groups);
        expect(part.courseInfos).toHaveLength(1);
        expect(part.courseInfos[0]?.about).toBe('Один\n\nДва');
        expect(part.courseInfos[0]?.advantages).toBe('П');
    });

    it('вид — первое непустое, расхождение даёт предупреждение', () => {
        const groups = glueShortCourses([
            registryRow('КРС-0001', { 'product.kind': '' }),
            registryRow('КРС-0002', { 'product.kind': 'ПК' }),
            registryRow('КРС-0003', { 'product.kind': 'ДПО' }),
        ]).groups;
        const { part } = run(groups);
        expect(part.courses[0]?.kindCode).toBe('ПК');
        expect(part.warnings).toContainEqual({
            kind: 'course_kind',
            value: 'расхождение вида: ПК; ДПО',
            sourceIds: ['КРС-0001', 'КРС-0002', 'КРС-0003'],
        });
    });

    it('notes склеенной группы: все разные значения, без повторов', () => {
        const groups = glueShortCourses([
            registryRow('КРС-0001', { 'product.schedule': 'Пн' }),
            registryRow('КРС-0002', { 'product.schedule': 'Вт' }),
            registryRow('КРС-0003', { 'product.schedule': 'Пн' }),
        ]).groups;
        const { part } = run(groups);
        expect(part.courses[0]?.notes).toBe('График: Пн\nГрафик: Вт');
    });
});

describe('mapCourses: source_id склеенного курса', () => {
    it('первый ID группы склейки задаёт внешний source_id курса', () => {
        const groups = glueShortCourses([
            record('КРС-0010', { 'service.batch': REGISTRY, 'product.price': '1000' }),
            record('КРС-0011', { 'service.batch': REGISTRY, 'product.price': '1000' }),
            record('КРС-0012', { 'service.batch': REGISTRY, 'product.price': '1000' }),
        ]).groups;
        const { part } = run(groups);
        expect(part.courses).toHaveLength(1);
        expect(part.courses[0].sourceIds[0]).toBe('КРС-0010');
    });

    it('внутренние id курсов берутся из генератора, а не из ID источника', () => {
        const { part } = run(single(record('КРС-0007', {})));
        expect(part.courses[0].id).not.toBe('КРС-0007');
    });
});

describe('mapCourses: варианты и цены', () => {
    it('цена даёт default и цену full; рассрочка и единовременно — свои цены', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.price': '10 000',
                    'product.price_installment': '1 000 ₽',
                    'product.price_lump_sum': '9 000',
                    'product.duration': '3 мес.',
                    'product.hours': '72',
                    'product.format': 'ДО',
                }),
            ),
        );
        expect(part.courseOffers).toHaveLength(1);
        expect(part.courseOffers[0]).toMatchObject({
            courseId: part.courses[0]?.id,
            tariff: 'default',
            studyFormatCode: 'course_do',
            duration: '3 мес.',
            hours: 72,
            notes: null,
        });
        const prices = part.coursePrices.map((price) => [price.kind, price.amount]);
        expect(prices).toEqual([
            ['full', 10000],
            ['installment', 1000],
            ['lump_sum', 9000],
        ]);
        expect(part.coursePrices.every((p) => p.courseOfferId === part.courseOffers[0]?.id)).toBe(
            true,
        );
    });

    it('default без цен: только срок / часы / форма и нет тарифов', () => {
        const variants: Record<string, string>[] = [
            { 'product.duration': '3 мес.' },
            { 'product.hours': '40' },
            { 'product.format': 'Очно' },
        ];
        for (const fields of variants) {
            const { part } = run(single(record('КРС-0001', fields)));
            expect(part.courseOffers).toHaveLength(1);
            expect(part.courseOffers[0]?.tariff).toBe('default');
            expect(part.coursePrices).toEqual([]);
        }
    });

    it('строка без цен, срока, часов и формы вариантов не даёт', () => {
        const { part } = run(single(record('КРС-0001', {})));
        expect(part.courseOffers).toEqual([]);
    });

    it('тарифы: price_base или hours дают вариант тарифа; срок и форма из строки', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.duration': '6 мес.',
                    'product.format': 'Онлайн',
                    'offer.basic.price_base': '20 000',
                    'offer.basic.hours': '100',
                    'offer.optima.price_base': '30 000',
                    'offer.premium.hours': '300',
                    'offer.premium.price_new_client': '1',
                }),
            ),
        );
        expect(part.courseOffers.map((offer) => offer.tariff)).toEqual([
            'basic',
            'optima',
            'premium',
        ]);
        for (const offer of part.courseOffers) {
            expect(offer.duration).toBe('6 мес.');
            expect(offer.studyFormatCode).toBe('course_online');
        }
        expect(part.courseOffers.map((offer) => offer.hours)).toEqual([100, null, 300]);
        expect(part.coursePrices.map((price) => [price.kind, price.amount])).toEqual([
            ['full', 20000],
            ['full', 30000],
        ]);
    });

    it('есть тарифы и нет цен default: default не создаётся только из срока/формы', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.duration': '6 мес.',
                    'offer.basic.price_base': '20 000',
                }),
            ),
        );
        expect(part.courseOffers.map((offer) => offer.tariff)).toEqual(['basic']);
    });

    it('есть тарифы и цена default: оба варианта', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.price': '5 000',
                    'offer.basic.price_base': '20 000',
                }),
            ),
        );
        expect(part.courseOffers.map((offer) => offer.tariff)).toEqual(['default', 'basic']);
    });

    it('тройная форма даёт 3 варианта', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.price': '5 000',
                    'product.format':
                        'Семейная с прикреплением/ Семейная без прикрепления/ Самообразование',
                }),
            ),
        );
        expect(part.courseOffers.map((offer) => offer.studyFormatCode)).toEqual([
            'course_family_attached',
            'course_family_unattached',
            'course_self_education',
        ]);
        expect(part.coursePrices).toHaveLength(3);
    });

    it('описательная форма: код и исходный текст в notes варианта', () => {
        const text =
            'Live-формат\nПрямые трансляции\nс сохранением на 30 дней после публикации урока';
        const { part } = run(
            single(record('КРС-0001', { 'product.format': text }, { 'product.format': 'Формат' })),
        );
        expect(part.courseOffers[0]?.studyFormatCode).toBe('course_online_live');
        expect(part.courseOffers[0]?.notes).toBe(`Формат: ${text}`);
    });

    it('неизвестная форма: null, notes и предупреждение format', () => {
        const { part } = run(
            single(
                record(
                    'КРС-0001',
                    { 'product.format': 'Телепатия', 'product.price': '1' },
                    { 'product.format': 'Формат' },
                ),
            ),
        );
        expect(part.courseOffers[0]?.studyFormatCode).toBeNull();
        expect(part.courseOffers[0]?.notes).toBe('Формат: Телепатия');
        expect(part.warnings).toContainEqual({
            kind: 'format',
            value: 'Телепатия',
            sourceIds: ['КРС-0001'],
        });
    });

    it('product.tariff уходит в notes варианта default', () => {
        const { part } = run(
            single(
                record(
                    'КРС-0001',
                    { 'product.price': '1', 'product.tariff': 'Стандарт' },
                    { 'product.tariff': 'Тариф' },
                ),
            ),
        );
        expect(part.courseOffers[0]?.notes).toBe('Тариф: Стандарт');
    });

    it('цены N2: «к», скобки -> notes, точка-разделитель тысяч', () => {
        const { part } = run(
            single(
                record('КРС-0001', {
                    'product.price': '1 000 000 руб. (год)',
                    'product.price_installment': '200к',
                    'product.price_lump_sum': '130.000',
                }),
            ),
        );
        expect(part.coursePrices.map((price) => [price.kind, price.amount])).toEqual([
            ['full', 1000000],
            ['installment', 200000],
            ['lump_sum', 130000],
        ]);
        expect(part.courseOffers[0]?.notes).toBe('цена: год');
    });

    it('нечисловая цена: строки цены нет, notes и предупреждение price', () => {
        const { part } = run(
            single(record('КРС-0001', { 'product.price': '15 000-60 000', 'product.hours': '10' })),
        );
        expect(part.coursePrices).toEqual([]);
        expect(part.courseOffers).toHaveLength(1);
        expect(part.courseOffers[0]?.notes).toBe('цена: 15 000-60 000');
        expect(part.warnings).toContainEqual({
            kind: 'price',
            value: '15 000-60 000',
            sourceIds: ['КРС-0001'],
        });
    });

    it('нечисловая цена тарифа уходит в notes тарифа', () => {
        const { part } = run(
            single(record('КРС-0001', { 'offer.basic.price_base': 'по запросу' })),
        );
        expect(part.courseOffers).toHaveLength(1);
        expect(part.courseOffers[0]?.tariff).toBe('basic');
        expect(part.courseOffers[0]?.notes).toBe('цена: по запросу');
        expect(part.coursePrices).toEqual([]);
    });

    describe('склеенная группа: каждая форма — свой default', () => {
        const registry = (id: string, format: string): SourceRecord =>
            record(id, {
                'service.batch': REGISTRY,
                'product.price': '1000',
                'product.duration': '3 мес.',
                'product.format': format,
            });

        it('«ДО» и «ДО: самостоятельное изучение» — два варианта с ценами группы', () => {
            const groups = glueShortCourses([
                registry('КРС-0001', 'ДО'),
                registry('КРС-0002', 'ДО: самостоятельное изучение'),
                registry('КРС-0003', 'ДО'),
            ]).groups;
            const { part } = run(groups);
            expect(part.courses).toHaveLength(1);
            expect(part.courseOffers.map((offer) => offer.studyFormatCode)).toEqual([
                'course_do',
                'course_do_self',
            ]);
            expect(part.coursePrices).toHaveLength(2);
            expect(part.coursePrices.every((price) => price.amount === 1000)).toBe(true);
        });

        it('синонимы одной формы дают один вариант', () => {
            const groups = glueShortCourses([
                registry('КРС-0001', 'ДО: самостоятельное изучение'),
                registry('КРС-0002', 'ДО: Самостоятельное изучение'),
            ]).groups;
            const { part } = run(groups);
            expect(part.courseOffers).toHaveLength(1);
        });

        it('пустая форма отдельного варианта не даёт, если есть заполненная', () => {
            const groups = glueShortCourses([
                registry('КРС-0001', ''),
                registry('КРС-0002', 'ДО'),
            ]).groups;
            const { part } = run(groups);
            expect(part.courseOffers.map((offer) => offer.studyFormatCode)).toEqual(['course_do']);
        });

        it('все формы пустые — один вариант без формы', () => {
            const groups = glueShortCourses([
                registry('КРС-0001', ''),
                registry('КРС-0002', ''),
            ]).groups;
            const { part } = run(groups);
            expect(part.courseOffers).toHaveLength(1);
            expect(part.courseOffers[0]?.studyFormatCode).toBeNull();
        });
    });
});

describe('mapCourses: дубль варианта в склеенном курсе', () => {
    it('строки с одинаковыми тарифом и формой не сливаются: валидатор видит дубль, значения не теряются', () => {
        const base = {
            'service.batch': REGISTRY,
            'product.price': '10000',
            'product.format': 'ДО',
        };
        const { part } = run([
            {
                records: [
                    record('КРС-1', {
                        ...base,
                        'product.hours': '16',
                        'product.price_installment': '1000',
                    }),
                    record('КРС-2', {
                        ...base,
                        'product.hours': '72',
                        'product.price_installment': '2000',
                    }),
                ],
            },
        ]);
        expect(part.courseOffers).toHaveLength(2);
        expect(
            part.courseOffers.map((offer) => offer.hours).sort((a, b) => (a ?? 0) - (b ?? 0)),
        ).toEqual([16, 72]);
        const plan = {
            organisations: [],
            qualificationProjects: [],
            programInfos: [],
            programs: [],
            programOffers: [],
            offerPrices: [],
            programExams: [],
            ...part,
            searchDocuments: [],
        };
        const { errors } = validateCatalogPlan(plan, SEED);
        const dup = errors.find((error) => error.rule === 'duplicate-course-offer');
        expect(dup?.sourceIds).toEqual(expect.arrayContaining(['КРС-1', 'КРС-2']));
    });

    it('группа из 7 строк: ошибка называет только 2 строки, давшие дубль', () => {
        const base = {
            'service.batch': REGISTRY,
            'product.price': '10000',
            'product.duration': '1 месяц',
            'product.format': 'ДО',
        };
        const records = ['1', '2', '3', '4', '5', '6', '7'].map((n) =>
            record(`КРС-${n}`, {
                ...base,
                ...(n === '3' ? { 'product.hours': '16' } : {}),
                ...(n === '5' ? { 'product.hours': '72' } : {}),
            }),
        );
        const { part } = run([{ records }]);
        expect(part.courseOffers).toHaveLength(2);
        const { errors } = validateCatalogPlan(
            {
                organisations: [],
                qualificationProjects: [],
                programInfos: [],
                programs: [],
                programOffers: [],
                offerPrices: [],
                programExams: [],
                ...part,
                searchDocuments: [],
            },
            SEED,
        );
        const dup = errors.filter((error) => error.rule === 'duplicate-course-offer');
        expect(dup).toHaveLength(1);
        expect([...(dup[0]?.sourceIds ?? [])].sort()).toEqual(['КРС-3', 'КРС-5']);
    });
});

describe('mapCourses: фикстура листа', () => {
    it('связывает все строки плана по id и не дублирует тариф+форму курса', () => {
        const { records } = parseSheet(coursesGridJson, COURSES_SHEET);
        const { groups } = glueShortCourses(records);
        const { part } = run(groups);
        expect(part.courses).toHaveLength(groups.length);
        const courseIds = new Set(part.courses.map((course) => course.id));
        const offerIds = new Set(part.courseOffers.map((offer) => offer.id));
        expect(part.courseOffers.every((offer) => courseIds.has(offer.courseId))).toBe(true);
        expect(part.coursePrices.every((price) => offerIds.has(price.courseOfferId))).toBe(true);
        const keys = part.courseOffers.map(
            (offer) => `${offer.courseId}|${offer.tariff}|${offer.studyFormatCode ?? ''}`,
        );
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe('mapCourses: коды из справочников', () => {
    it('вид курса вне переданного справочника -> предупреждение course_kind, код null', () => {
        const ids = createSequentialIdGenerator();
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            courseKinds: SEED.courseKinds.filter((v) => v.code !== 'ПК'),
        });
        const part = mapCourses(
            single(record('КРС-0001', { 'product.kind': 'ПК' })),
            new OrganisationRegistry(ids),
            ids,
            dictionaries,
        );
        expect(part.courses[0].kindCode).toBeNull();
        expect(part.warnings.some((w) => w.kind === 'course_kind')).toBe(true);
    });
});
