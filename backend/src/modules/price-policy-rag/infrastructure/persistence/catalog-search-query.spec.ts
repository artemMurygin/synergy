import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import {
    CatalogFilter,
    type CatalogFilterInput,
    type CatalogKind,
} from '../../domain/search/catalog-filter';
import type { RankedCandidate } from '../../domain/search/rrf';
import { CatalogDictionaryReader } from './catalog-dictionary-reader';
import { CatalogSearchQuery } from './catalog-search-query';
import { basis, CatalogSearchFixtures, MODEL } from './catalog-search.fixtures';

// Интеграционный тест: нужна PostgreSQL с vector и pg_search. Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const filterOf = (
    kind: CatalogKind,
    input: CatalogFilterInput,
    query: string | undefined = 'q',
): CatalogFilter => CatalogFilter.create(kind, input, query);

describe.skipIf(adminUrl === undefined)('CatalogSearchQuery', () => {
    const dbName = `catalog_search_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: CatalogSearchQuery;
    let dictionaries: CatalogDictionaryReader;
    let fx: CatalogSearchFixtures;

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
        dictionaries = new CatalogDictionaryReader(pool, 0);
        query = new CatalogSearchQuery(pool, dictionaries);
        fx = new CatalogSearchFixtures(client);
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
        await fx.truncate();
    });

    /** id записей, прошедших фильтр (findFiltered с большим лимитом). */
    const filtered = async (filter: CatalogFilter): Promise<string[]> =>
        (await query.findFiltered(filter, 'title', 100)).map((ref) => ref.id);

    describe('фильтры (6.1)', () => {
        it('организация, уровень, господдержка: значения внутри фильтра - ИЛИ, разные - И', async () => {
            const a = await fx.program({
                organisation: 'Синергия',
                level: 'БАК',
                governmentSupport: true,
            });
            const b = await fx.program({
                organisation: 'МОИ',
                level: 'БАК',
                governmentSupport: true,
            });
            const c = await fx.program({
                organisation: 'Синергия',
                level: 'МАГ',
                governmentSupport: true,
            });
            const d = await fx.program({
                organisation: 'Синергия',
                level: 'БАК',
                governmentSupport: false,
            });

            expect(
                await filtered(filterOf('program', { organisation: ['Синергия', 'МОИ'] })),
            ).toEqual(expect.arrayContaining([a, b, c, d]));
            expect(
                await filtered(
                    filterOf('program', { organisation: ['Синергия'], level: ['БАК', 'МАГ'] }),
                ),
            ).toEqual(expect.arrayContaining([a, c, d]));
            const strict = await filtered(
                filterOf('program', {
                    organisation: ['Синергия'],
                    level: ['БАК'],
                    governmentSupport: true,
                }),
            );
            expect(strict).toEqual([a]);
            expect(strict).not.toContain(b);
        });

        it('вид курса и организация для курсов', async () => {
            const pk = await fx.course({ kind: 'ПК', organisation: 'Синергия' });
            await fx.course({ kind: 'ПП', organisation: 'Синергия' });
            await fx.course({ kind: 'ПК', organisation: 'МОИ' });
            expect(
                await filtered(
                    filterOf('course', { courseKind: ['ПК'], organisation: ['Синергия'] }),
                ),
            ).toEqual([pk]);
        });

        it('пустые атрибуты при фильтре не проходят', async () => {
            const noLevel = await fx.program({ level: null, organisation: 'Синергия' });
            const noOrg = await fx.program({ level: 'БАК', organisation: null });
            const full = await fx.program({ level: 'БАК', organisation: 'Синергия' });
            const noKind = await fx.course({ kind: null, organisation: 'Синергия' });

            const byLevel = await filtered(filterOf('program', { level: ['БАК', 'МАГ'] }));
            expect(byLevel).toContain(full);
            expect(byLevel).not.toContain(noLevel);
            const byOrg = await filtered(filterOf('program', { organisation: ['Синергия'] }));
            expect(byOrg).not.toContain(noOrg);
            expect(await filtered(filterOf('course', { courseKind: ['ПК', 'ПП'] }))).not.toContain(
                noKind,
            );
        });

        it('запись без source_id не попадает в выдачу', async () => {
            await fx.program({ sourceId: null });
            const ok = await fx.program({ sourceId: 'ПРГ-0001' });
            expect(await filtered(filterOf('program', { level: ['БАК'] }))).toEqual([ok]);
        });

        it('kind=any возвращает и программы, и курсы', async () => {
            const p = await fx.program({ organisation: 'Синергия' });
            const c = await fx.course({ organisation: 'Синергия' });
            const refs = await query.findFiltered(
                filterOf('any', { organisation: ['Синергия'] }),
                'title',
                10,
            );
            expect(refs).toEqual(
                expect.arrayContaining([
                    { kind: 'program', id: p },
                    { kind: 'course', id: c },
                ]),
            );
            expect(refs).toHaveLength(2);
        });

        it('сценарий «Условия на одном варианте»: форма и база должны совпасть на одном варианте', async () => {
            const split = await fx.program();
            await fx.programOffer(split, { format: 'pko', base: 'grade11', firstYear: 120000 });
            await fx.programOffer(split, { format: 'distance', base: 'spo', firstYear: 90000 });
            const same = await fx.program();
            await fx.programOffer(same, { format: 'distance', base: 'grade11', firstYear: 100000 });

            const ids = await filtered(
                filterOf('program', { formatGroup: ['distance'], admissionBase: ['grade11'] }),
            );
            expect(ids).toEqual([same]);
        });

        it('цена программы - первый год, обычная цена, на том же варианте', async () => {
            const a = await fx.program();
            // дешёвый вариант - другой формы; подходящий по форме стоит дороже лимита
            await fx.programOffer(a, { format: 'pko', firstYear: 50000 });
            await fx.programOffer(a, { format: 'distance', firstYear: 150000 });
            const b = await fx.program();
            // цена гарантии и следующих лет ниже лимита, но не считается
            await fx.programOffer(b, {
                format: 'distance',
                firstYear: 150000,
                firstYearGuarantee: 10000,
                nextYears: 10000,
            });
            const c = await fx.program();
            await fx.programOffer(c, { format: 'distance', firstYear: 90000 });
            const noPrice = await fx.program();
            await fx.programOffer(noPrice, { format: 'distance' });

            expect(await filtered(filterOf('program', { priceMax: 100000 }))).toEqual(
                expect.arrayContaining([a, c]),
            );
            const ids = await filtered(
                filterOf('program', { priceMax: 100000, formatGroup: ['distance'] }),
            );
            expect(ids).toEqual([c]);
            expect(await filtered(filterOf('program', { priceMax: 100000 }))).not.toContain(b);
            expect(await filtered(filterOf('program', { priceMax: 100000 }))).not.toContain(
                noPrice,
            );
        });

        it('цена курса - full, иначе lump_sum', async () => {
            const fullOnly = await fx.course();
            await fx.courseOffer(fullOnly, { format: 'course_online', full: 4000 });
            // full дороже лимита, lump_sum дешевле: считается full
            const fullWins = await fx.course();
            await fx.courseOffer(fullWins, { format: 'course_online', full: 9000, lumpSum: 3000 });
            const lumpFallback = await fx.course();
            await fx.courseOffer(lumpFallback, { format: 'course_online', lumpSum: 3500 });
            const installmentOnly = await fx.course();
            await fx.courseOffer(installmentOnly, { format: 'course_online', installment: 100 });

            const ids = await filtered(filterOf('course', { priceMax: 5000 }));
            expect(ids.sort()).toEqual([fullOnly, lumpFallback].sort());
        });

        it('сценарий «Курс без формата»: при фильтре по формату курса нет', async () => {
            const noFormat = await fx.course();
            await fx.courseOffer(noFormat, { format: null, full: 1000 });
            const online = await fx.course();
            await fx.courseOffer(online, { format: 'course_online', full: 1000 });

            expect(await filtered(filterOf('course', { formatGroup: ['distance'] }))).toEqual([
                online,
            ]);
            // без фильтра по формату курс остаётся
            expect(await filtered(filterOf('course', { priceMax: 2000 }))).toEqual(
                expect.arrayContaining([noFormat, online]),
            );
        });

        it('группа форматов: форма может входить в несколько групп', async () => {
            const p = await fx.program();
            await fx.programOffer(p, { format: 'pvo_full', firstYear: 1 });
            expect(await filtered(filterOf('program', { formatGroup: ['offline'] }))).toEqual([p]);
            expect(
                await filtered(filterOf('program', { formatGroup: ['evening_weekend'] })),
            ).toEqual([p]);
            expect(await filtered(filterOf('program', { formatGroup: ['distance'] }))).toEqual([]);
        });
    });

    describe('findFiltered: сортировка и лимит', () => {
        it('price_asc: по минимальной подходящей цене, записи без цены в конце', async () => {
            const cheap = await fx.program({ direction: 'Б' });
            await fx.programOffer(cheap, { format: 'pko', firstYear: 50000 });
            const mid = await fx.program({ direction: 'А' });
            await fx.programOffer(mid, { format: 'pko', firstYear: 80000 });
            await fx.programOffer(mid, { format: 'distance', firstYear: 120000 });
            const noPrice = await fx.program({ direction: 'В' });
            await fx.programOffer(noPrice, { format: 'pko' });

            const refs = await query.findFiltered(
                filterOf('program', { level: ['БАК'] }),
                'price_asc',
                10,
            );
            expect(refs.map((r) => r.id)).toEqual([cheap, mid, noPrice]);
        });

        it('title: по алфавиту названия', async () => {
            const b = await fx.program({ direction: 'Бухгалтерия' });
            const a = await fx.program({ direction: 'Архитектура' });
            const refs = await query.findFiltered(
                filterOf('program', { level: ['БАК'] }),
                'title',
                10,
            );
            expect(refs.map((r) => r.id)).toEqual([a, b]);
        });

        it('limit ограничивает выборку', async () => {
            for (let i = 0; i < 5; i += 1) await fx.program({ direction: `Н${String(i)}` });
            const refs = await query.findFiltered(
                filterOf('program', { level: ['БАК'] }),
                'title',
                3,
            );
            expect(refs).toHaveLength(3);
        });
    });

    describe('findCandidates (6.2)', () => {
        const find = (
            filter: CatalogFilter,
            text: string,
            vector: readonly number[] | null,
            limit = 30,
        ): Promise<RankedCandidate[]> => query.findCandidates(filter, text, vector, MODEL, limit);

        it('BM25: находит по словоформе, возвращает summary и убывающий rrfScore', async () => {
            const a = await fx.program({ direction: 'А' });
            const b = await fx.program({ direction: 'Б' });
            await fx.document('program', a, 'Подготовка дизайнеров интерьера дизайнер дизайн');
            await fx.document('program', b, 'Бухгалтерский учёт и один дизайнер');
            const res = await find(filterOf('any', {}, 'дизайнер'), 'дизайнер', null);
            expect(res.map((r) => r.id)).toEqual([a, b]);
            expect(res[0].summary).toContain('интерьера');
            expect(res[0].rrfScore).toBeGreaterThan(res[1].rrfScore);
            expect(res[0].rrfScore).toBeCloseTo(1 / 61, 6);
        });

        it('запись, найденная только векторно, попадает в кандидаты', async () => {
            const lexical = await fx.program({ direction: 'А' });
            const semantic = await fx.program({ direction: 'Б' });
            await fx.document('program', lexical, 'Курс про котиков и собак', basis(10));
            await fx.document('program', semantic, 'Совсем другой текст без совпадений', basis(0));

            const bm25Only = await find(filterOf('any', {}, 'котиков'), 'котиков', null);
            expect(bm25Only.map((r) => r.id)).toEqual([lexical]);

            const hybrid = await find(filterOf('any', {}, 'котиков'), 'котиков', basis(0));
            expect(hybrid.map((r) => r.id)).toEqual(expect.arrayContaining([lexical, semantic]));
            const semanticHit = hybrid.find((r) => r.id === semantic);
            expect(semanticHit?.summary).toBe('Совсем другой текст без совпадений');
        });

        it('фильтр отсекает запись с лучшим BM25', async () => {
            const best = await fx.program({ level: 'МАГ' });
            const other = await fx.program({ level: 'БАК' });
            await fx.document('program', best, 'дизайн дизайн дизайн дизайн');
            await fx.document('program', other, 'дизайн и ещё много разных слов вокруг');
            const res = await find(
                filterOf('program', { level: ['БАК'] }, 'дизайн'),
                'дизайн',
                null,
            );
            expect(res.map((r) => r.id)).toEqual([other]);
        });

        it('фильтр применяется и к векторной ветке', async () => {
            const cut = await fx.program({ level: 'МАГ' });
            const kept = await fx.program({ level: 'БАК' });
            await fx.document('program', cut, 'первый документ', basis(0));
            await fx.document('program', kept, 'второй документ', basis(5));
            const res = await find(
                filterOf('program', { level: ['БАК'] }, 'x'),
                'нет совпадений',
                basis(0),
            );
            expect(res.map((r) => r.id)).toEqual([kept]);
        });

        it('в векторную ветку входят только документы с embedding_model = model', async () => {
            const same = await fx.program({ direction: 'А' });
            const foreign = await fx.program({ direction: 'Б' });
            await fx.document('program', same, 'документ первый', basis(3), MODEL);
            await fx.document('program', foreign, 'документ второй', basis(0), 'other/model');
            const res = await find(filterOf('any', {}, 'x'), 'нет совпадений', basis(0));
            expect(res.map((r) => r.id)).toEqual([same]);
        });

        it('RRF: запись в обеих ветках стоит выше записей из одной', async () => {
            const both = await fx.program({ direction: 'А' });
            const onlyBm25 = await fx.program({ direction: 'Б' });
            const onlyVec = await fx.program({ direction: 'В' });
            await fx.document('program', both, 'ракета ракета', basis(0));
            await fx.document('program', onlyBm25, 'ракета и слова', basis(7));
            await fx.document('program', onlyVec, 'совсем другое', basis(1, 0.1));
            const res = await find(filterOf('any', {}, 'ракета'), 'ракета', basis(0));
            expect(res[0].id).toBe(both);
            expect(res[0].rrfScore).toBeCloseTo(2 / 61, 6);
        });

        it('лимит результата: top-N после слияния', async () => {
            for (let i = 0; i < 5; i += 1) {
                const id = await fx.program({ direction: `Н${String(i)}` });
                await fx.document('program', id, `ракета номер ${String(i)}`);
            }
            const res = await find(filterOf('any', {}, 'ракета'), 'ракета', null, 3);
            expect(res).toHaveLength(3);
        });

        it('курсы и программы ищутся вместе при kind=any', async () => {
            const p = await fx.program();
            const c = await fx.course();
            await fx.document('program', p, 'аналитика данных');
            await fx.document('course', c, 'аналитика данных для начинающих');
            const res = await find(filterOf('any', {}, 'аналитика'), 'аналитика', null);
            expect(res.map((r) => r.kind).sort()).toEqual(['course', 'program']);
        });
    });

    describe('countFacets, loadCards, countRelaxHints (6.3)', () => {
        it('countFacets: total и фасеты по убыванию, запись с несколькими вариантами - один раз', async () => {
            const p1 = await fx.program({ organisation: 'Синергия', level: 'БАК' });
            await fx.programOffer(p1, { format: 'pko', base: 'grade11', firstYear: 1 });
            await fx.programOffer(p1, { format: 'pko_online', base: 'spo', firstYear: 1 });
            await fx.programOffer(p1, { format: 'distance', base: 'vo', firstYear: 1 });
            const p2 = await fx.program({ organisation: 'Синергия', level: 'БАК' });
            await fx.programOffer(p2, { format: 'distance', firstYear: 1 });
            const p3 = await fx.program({ organisation: 'МОИ', level: 'МАГ' });
            await fx.programOffer(p3, { format: 'pko', firstYear: 1 });
            await fx.program({ organisation: null, level: null });
            await fx.program({ sourceId: null, organisation: 'Синергия' });
            const c1 = await fx.course({ kind: 'ПК', organisation: 'Синергия' });
            await fx.courseOffer(c1, { format: 'course_online' });

            const { total, facets } = await query.countFacets(filterOf('any', {}, 'q'));
            expect(total).toBe(5);
            expect(facets.kind).toEqual([
                { value: 'program', count: 4 },
                { value: 'course', count: 1 },
            ]);
            expect(facets.level).toEqual([
                { value: 'БАК', count: 2 },
                { value: 'МАГ', count: 1 },
            ]);
            expect(facets.organisation).toEqual([
                { value: 'Синергия', count: 3 },
                { value: 'МОИ', count: 1 },
            ]);
            expect(facets.courseKind).toEqual([{ value: 'ПК', count: 1 }]);
            // p1 имеет pko (offline) и два distance-варианта (pko_online, distance): distance считается один раз
            expect(facets.formatGroup).toEqual([
                { value: 'distance', count: 3 },
                { value: 'offline', count: 2 },
            ]);
        });

        it('countFacets: не больше 10 значений в группе', async () => {
            for (let i = 0; i < 13; i += 1)
                await fx.program({ organisation: `Орг ${String(i).padStart(2, '0')}` });
            const { total, facets } = await query.countFacets(
                filterOf('program', { level: ['БАК'] }),
            );
            expect(total).toBe(13);
            expect(facets.organisation).toHaveLength(10);
        });

        it('countFacets: учитывает фильтры', async () => {
            const a = await fx.program({ organisation: 'Синергия' });
            await fx.programOffer(a, { format: 'distance', firstYear: 50000 });
            const b = await fx.program({ organisation: 'МОИ' });
            await fx.programOffer(b, { format: 'distance', firstYear: 500000 });
            const { total, facets } = await query.countFacets(
                filterOf('program', { priceMax: 100000 }),
            );
            expect(total).toBe(1);
            expect(facets.organisation).toEqual([{ value: 'Синергия', count: 1 }]);
        });

        it('loadCards: заголовок, подзаголовок, формы и цены только подходящих вариантов', async () => {
            const p = await fx.program({
                sourceId: 'ПРГ-0100',
                direction: 'Дизайн',
                profile: 'Графика',
                level: 'БАК',
                directionCode: '54.03.01',
                organisation: 'Синергия',
            });
            await fx.programOffer(p, { format: 'distance', base: 'grade11', firstYear: 100000 });
            await fx.programOffer(p, { format: 'pko', base: 'grade11', firstYear: 200000 });
            await fx.programOffer(p, { format: 'distance', base: 'spo', firstYear: 50000 });
            await fx.document('program', p, 'Программа: Дизайн\nО программе: текст');

            const filter = filterOf('program', {
                formatGroup: ['distance'],
                admissionBase: ['grade11'],
            });
            const [card] = await query.loadCards([{ kind: 'program', id: p }], filter);
            expect(card).toMatchObject({
                kind: 'program',
                id: p,
                sourceId: 'ПРГ-0100',
                title: 'Дизайн — Графика',
                subtitle: 'Бакалавриат · 54.03.01',
                organisation: 'Синергия',

                priceMin: 100000,
                priceMax: 100000,
            });
            expect(card.formats).toHaveLength(1);
            expect(card.summary).toContain('О программе');

            // без фильтров - все варианты
            const [all] = await query.loadCards(
                [{ kind: 'program', id: p }],
                filterOf('program', {}, 'q'),
            );
            expect(all.formats).toHaveLength(2);
            expect(all.priceMin).toBe(50000);
            expect(all.priceMax).toBe(200000);
        });

        it('loadCards: коды форм подходящих вариантов и код уровня программы', async () => {
            const p = await fx.program({
                sourceId: 'ПРГ-0101',
                direction: 'Дизайн',
                profile: 'Графика',
                level: 'БАК',
                organisation: 'Синергия',
            });
            await fx.programOffer(p, { format: 'distance', base: 'grade11', firstYear: 100000 });
            await fx.programOffer(p, { format: 'pko', base: 'grade11', firstYear: 200000 });

            const [all] = await query.loadCards(
                [{ kind: 'program', id: p }],
                filterOf('program', {}, 'q'),
            );
            expect(all.levelCode).toBe('БАК');
            expect(all.formatItems?.map((item) => item.code).sort()).toEqual(['distance', 'pko']);
            expect(all.formatItems).toHaveLength(all.formats.length);
            for (const item of all.formatItems ?? []) expect(all.formats).toContain(item.name);

            const [part] = await query.loadCards(
                [{ kind: 'program', id: p }],
                filterOf('program', { formatGroup: ['distance'] }),
            );
            expect(part.formatItems?.map((item) => item.code)).toEqual(['distance']);
        });

        it('loadCards: курс - вид и часы, цена full иначе lump_sum, порядок как в refs', async () => {
            const c = await fx.course({
                sourceId: 'КРС-0200',
                name: 'Excel',
                kind: 'ПК',
                organisation: 'Синергия',
            });
            await fx.courseOffer(c, {
                format: 'course_online',
                hours: 72,
                full: 9000,
                lumpSum: 7000,
            });
            await fx.courseOffer(c, {
                format: 'course_online',
                tariff: 'basic',
                hours: 40,
                lumpSum: 4000,
            });
            const p = await fx.program({ sourceId: 'ПРГ-0201' });
            const cards = await query.loadCards(
                [
                    { kind: 'program', id: p },
                    { kind: 'course', id: c },
                ],
                filterOf('any', { organisation: ['Синергия'] }),
            );
            expect(cards.map((card) => card.kind)).toEqual(['program', 'course']);
            expect(cards[1]).toMatchObject({
                sourceId: 'КРС-0200',
                title: 'Excel',
                subtitle: 'Повышение квалификации · 40 ч',
                priceMin: 4000,
                priceMax: 9000,
            });
        });

        it('loadCards: details программы - сырые поля и агрегаты только подходящих вариантов', async () => {
            const p = await fx.program({
                sourceId: 'ПРГ-0300',
                direction: 'Дизайн',
                level: 'БАК',
                directionCode: '54.03.01',
                organisation: 'Синергия',
                governmentSupport: true,
                specialization: '   ',
                qualificationDiploma: 'Дизайнер',
                notes: 'Примечание программы',
            });
            await fx.programOffer(p, {
                format: 'distance',
                base: 'grade11',
                duration: '4 года',
                notes: 'Скидка',
                firstYear: 100000,
            });
            await fx.programOffer(p, {
                format: 'distance',
                base: 'vo',
                duration: '3 года',
                firstYear: 110000,
            });
            // заочный вариант - вне фильтра «очно»
            await fx.programOffer(p, {
                format: 'pko',
                base: 'spo',
                duration: '5 лет',
                notes: 'Только заочно',
                firstYear: 90000,
            });
            const c = await fx.course({ sourceId: 'КРС-0300', name: 'Курс' });
            await fx.courseOffer(c, { format: 'course_online', hours: 10, lumpSum: 1000 });

            const [card, course] = await query.loadCards(
                [
                    { kind: 'program', id: p },
                    { kind: 'course', id: c },
                ],
                filterOf('any', { formatGroup: ['distance'] }),
            );
            expect(card.details).toMatchObject({
                level: 'Бакалавриат',
                governmentSupport: true,
                direction: 'Дизайн',
                directionCode: '54.03.01',
                qualificationDiploma: 'Дизайнер',
                notes: 'Примечание программы',
            });
            expect([...(card.details?.durations ?? [])].sort()).toEqual(['3 года', '4 года']);
            expect(card.details?.admissionBases).toHaveLength(2);
            expect((card.details?.offerNotes ?? []).filter((n) => n !== null)).toEqual(['Скидка']);
            expect(card.details?.specialization?.trim()).toBe('');
            expect(course.details).toBeUndefined();

            const [all] = await query.loadCards(
                [{ kind: 'program', id: p }],
                filterOf('program', {}, 'q'),
            );
            expect(all.details?.durations).toHaveLength(3);
            expect(all.details?.admissionBases).toHaveLength(3);
        });

        it('loadCards: пустой список и запись без source_id', async () => {
            expect(await query.loadCards([], filterOf('any', {}, 'q'))).toEqual([]);
            const p = await fx.program({ sourceId: null });
            const [card] = await query.loadCards(
                [{ kind: 'program', id: p }],
                filterOf('any', {}, 'q'),
            );
            expect(card.sourceId).toBeNull();
        });

        it('сценарий «Слишком дешёвый курс»: подсказки без фильтров и неизвестные значения', async () => {
            const fits = await fx.course();
            await fx.courseOffer(fits, { format: 'course_online', full: 4000 });
            const pricey = await fx.course();
            await fx.courseOffer(pricey, { format: 'course_online', full: 9000 });
            const offline = await fx.course();
            await fx.courseOffer(offline, { format: 'course_offline', full: 3000 });
            const noFormat = await fx.course();
            await fx.courseOffer(noFormat, { format: null, full: 2000 });
            await fx.courseOffer(noFormat, { format: null, tariff: 'basic', full: 2500 });

            const filter = filterOf('course', { formatGroup: ['distance'], priceMax: 5000 });
            expect((await query.countFacets(filter)).total).toBe(1);
            const hints = await query.countRelaxHints(filter);
            // без price_max: два онлайн-курса; без format_group: три курса дешевле 5000 (+ без формата)
            expect(hints.withoutFilter).toEqual({ price_max: 2, format_group: 3 });
            expect(hints.unknownValues).toEqual({ format_group: 1 });
        });

        it('countRelaxHints: только заданные фильтры; организация и уровень пустые', async () => {
            await fx.program({ level: 'БАК', organisation: 'Синергия' });
            await fx.program({ level: 'МАГ', organisation: 'Синергия' });
            await fx.program({ level: null, organisation: 'Синергия' });
            await fx.program({ level: 'БАК', organisation: null });
            const hints = await query.countRelaxHints(
                filterOf('program', { level: ['БАК'], organisation: ['Синергия'] }),
            );
            expect(Object.keys(hints.withoutFilter).sort()).toEqual(['level', 'organisation']);
            expect(Object.keys(hints.unknownValues).sort()).toEqual(['level', 'organisation']);
            // без level: Синергия (3), без organisation: БАК (2)
            expect(hints.withoutFilter).toEqual({ level: 3, organisation: 2 });
            expect(hints.unknownValues).toEqual({ level: 1, organisation: 1 });
        });

        it('countRelaxHints: база и цена на варианте; без заданных фильтров - пусто', async () => {
            const p = await fx.program();
            await fx.programOffer(p, { format: 'distance', base: 'grade11', firstYear: 150000 });
            const hints = await query.countRelaxHints(
                filterOf('program', { admissionBase: ['grade11'], priceMax: 100000 }),
            );
            expect(hints.withoutFilter).toEqual({ admission_base: 0, price_max: 1 });
            expect(hints.unknownValues).toEqual({});
            const none = await query.countRelaxHints(filterOf('any', {}, 'q'));
            expect(none).toEqual({ withoutFilter: {}, unknownValues: {} });
        });
    });
});
