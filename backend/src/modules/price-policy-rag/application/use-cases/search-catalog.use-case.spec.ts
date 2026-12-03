import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi, type MockInstance } from 'vitest';

import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
} from '../../domain/catalog-dictionaries';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import type { CardData } from '../../domain/search/catalog-card';
import type { RankedCandidate } from '../../domain/search/rrf';
import { FakeEmbeddingClient } from '../test-doubles';
import {
    FakeReranker,
    InMemoryCatalogSearchQuery,
    StaticDictionaryReader,
    type InMemoryCatalogSearchData,
} from '../search-test-doubles';
import { EmbeddingRequestError } from '../../domain/errors';
import { EmbeddingClientPort } from '../../domain/ports/embedding-client.port';
import { RelatedCoursesFinder } from '../related-courses-finder';
import {
    SearchCatalogUseCase,
    type SearchCatalogInput,
    type SearchCatalogResult,
} from './search-catalog.use-case';

const MODEL = 'openai/text-embedding-3-small';

function candidate(n: number): RankedCandidate {
    return {
        kind: 'program',
        id: `id-${String(n)}`,
        rrfScore: 1 / n,
        summary: `Заголовок ${String(n)}\nО программе: финансы и бухгалтерия ${String(n)}`,
    };
}

function card(n: number, sourceId: string | null = `ПРГ-${String(n).padStart(4, '0')}`): CardData {
    return {
        kind: 'program',
        id: `id-${String(n)}`,
        sourceId,
        title: `Программа ${String(n)}`,
        subtitle: 'Бакалавриат · 38.03.01',
        organisation: 'Синергия',
        formats: ['Онлайн'],
        priceMin: 100_000,
        priceMax: 120_000,
        summary: `Заголовок ${String(n)}\nО программе: финансы и бухгалтерия ${String(n)}`,
    };
}

const facets = {
    total: 5,
    facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
};

function data(count = 5): InMemoryCatalogSearchData {
    const nums = Array.from({ length: count }, (_, i) => i + 1);
    return {
        candidates: nums.map(candidate),
        filtered: nums.map((n) => ({ kind: 'program' as const, id: `id-${String(n)}` })),
        cards: nums.map((n) => card(n)),
        facets: { ...facets, total: count },
    };
}

class ThrowingEmbedding extends EmbeddingClientPort {
    embed(): Promise<never> {
        return Promise.reject(new EmbeddingRequestError('secret query text', 500, true));
    }
}

class HangingEmbedding extends EmbeddingClientPort {
    embed(_t: readonly string[], signal?: AbortSignal): Promise<never> {
        return new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
                reject(new Error('aborted'));
            });
        });
    }
}

function setup(
    options: {
        data?: InMemoryCatalogSearchData;
        embeddings?: EmbeddingClientPort | null;
        reranker?: FakeReranker | null;
        /** Реранкер подбора подходящих курсов; по умолчанию тот же, что у поиска. */
        relatedReranker?: FakeReranker | null;
        /** false - подбор подходящих курсов выключен (тесты основного конвейера). */
        related?: boolean;
    } = {},
): {
    search: InMemoryCatalogSearchQuery;
    embeddings: EmbeddingClientPort | null;
    reranker: FakeReranker | null;
    warn: MockInstance;
    useCase: SearchCatalogUseCase;
} {
    const search = new InMemoryCatalogSearchQuery(options.data ?? data());
    const embeddings =
        options.embeddings === undefined ? new FakeEmbeddingClient() : options.embeddings;
    const reranker =
        options.reranker === undefined ? new FakeReranker('reverse') : options.reranker;
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const warn = vi.spyOn(logger, 'warn');
    const finder = new RelatedCoursesFinder(
        search,
        new StaticDictionaryReader(),
        options.relatedReranker === undefined ? reranker : options.relatedReranker,
        logger,
        {
            embeddingModel: MODEL,
            limit: 5,
            fallbackLimit: 3,
            minScore: 0.3,
            timeoutMs: 50,
            candidates: 30,
        },
    );
    const useCase = new SearchCatalogUseCase(
        search,
        new StaticDictionaryReader(),
        embeddings,
        reranker,
        logger,
        { embeddingModel: MODEL, embeddingTimeoutMs: 30, rerankTimeoutMs: 30 },
        options.related === false ? null : finder,
    );
    return { search, embeddings, reranker, warn, useCase };
}

const base: SearchCatalogInput = {
    query: 'финансы',
    kind: 'any',
    filters: {},
    sort: 'relevance',
    limit: 3,
};

describe('SearchCatalogUseCase: конвейер', () => {
    it('эмбеддинг и фасеты, кандидаты, реранкинг top-30, карточки top-limit с why', async () => {
        const { useCase, search, reranker, embeddings } = setup({ related: false });
        const out = await useCase.execute(base);

        expect((embeddings as FakeEmbeddingClient).batches).toEqual([['финансы']]);
        expect(search.countFacetsCalls).toHaveLength(1);
        expect(search.findCandidatesCalls).toHaveLength(1);
        expect(search.findCandidatesCalls[0].limit).toBe(30);
        expect(search.findCandidatesCalls[0].queryVector).not.toBeNull();
        expect(search.findCandidatesCalls[0].embeddingModel).toBe(MODEL);
        expect(reranker?.calls[0].documents).toHaveLength(5);
        // 'reverse' ставит последних первыми
        expect(out.results.map((r) => r.sourceId)).toEqual(['ПРГ-0005', 'ПРГ-0004', 'ПРГ-0003']);
        expect(out.results[0].why).toContain('финансы');
        expect(out.results[0].price).toBe('100 000–120 000 ₽ в год, первый год');
        expect(out.total).toBe(5);
        expect(out.degraded).toEqual([]);
        expect(search.loadCardsCalls[0].refs).toHaveLength(3);
    });

    it('замеряет тайминги шагов', async () => {
        const { useCase } = setup();
        const out = await useCase.execute(base);
        expect(Object.keys(out.timings).sort()).toEqual(
            ['embeddingMs', 'facetsMs', 'rerankMs', 'sqlMs', 'totalMs'].sort(),
        );
        expect(out.timings.totalMs).toBeGreaterThanOrEqual(0);
    });

    it('без query: findFiltered, price_asc, без эмбеддинга и реранкинга', async () => {
        const { useCase, search, reranker, embeddings } = setup({ related: false });
        const out = await useCase.execute({
            ...base,
            query: undefined,
            filters: { organisation: ['Синергия'] },
        });
        expect(search.findFilteredCalls).toEqual([
            expect.objectContaining({ sort: 'price_asc', limit: 3 }),
        ]);
        expect(search.findCandidatesCalls).toHaveLength(0);
        expect(reranker?.calls).toHaveLength(0);
        expect((embeddings as FakeEmbeddingClient).batches).toHaveLength(0);
        expect(out.results).toHaveLength(3);
        expect(out.degraded).toEqual([]);
    });

    it('без query сортировка title передаётся в выборку', async () => {
        const { useCase, search } = setup();
        await useCase.execute({
            ...base,
            query: undefined,
            sort: 'title',
            filters: { organisation: ['Синергия'] },
        });
        expect(search.findFilteredCalls[0].sort).toBe('title');
    });

    it('неизвестная организация - ошибка со списком допустимых, поиск не выполняется', async () => {
        const { useCase, search } = setup({
            data: { ...data(3), organisations: ['Университет «Синергия»', 'Колледж'] },
        });
        const error = await useCase
            .execute({ ...base, filters: { organisation: ['Синергия'] } })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogFilterError);
        expect((error as Error).message).toContain('Университет «Синергия»');
        expect((error as Error).message).toContain('Колледж');
        expect(search.countFacetsCalls).toHaveLength(0);
    });

    it.each([
        ['level', 'level', 'bachelor'],
        ['admission_base', 'admissionBase', 'grade99'],
        ['course_kind', 'courseKind', 'ХХ'],
    ])(
        'неизвестное значение фильтра %s - ошибка с допустимыми кодами, поиск не выполняется',
        async (name, key, bad) => {
            const { useCase, search } = setup();
            const error = await useCase
                .execute({ ...base, kind: 'any', filters: { [key]: [bad] } })
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(CatalogFilterError);
            const message = (error as Error).message;
            expect(message).toContain(`filters.${name}`);
            expect(message).toContain(bad);
            expect(message).toContain('Допустимо');
            expect(search.countFacetsCalls).toHaveLength(0);
        },
    );

    it('значения фильтров проверяются по справочникам из ридера, а не по seed', async () => {
        const seed = catalogDictionariesFromSeed();
        const custom = createCatalogDictionaries({
            ...seed,
            programLevels: [
                ...seed.programLevels,
                { id: 99, code: 'НОВ', name: 'Новый уровень', sortOrder: 99 },
            ],
        });
        const search = new InMemoryCatalogSearchQuery(data());
        const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
        const useCase = new SearchCatalogUseCase(
            search,
            new StaticDictionaryReader(custom),
            null,
            null,
            logger,
            { embeddingModel: MODEL },
        );
        await expect(
            useCase.execute({ ...base, kind: 'program', filters: { level: ['НОВ'] } }),
        ).resolves.toBeDefined();
    });

    it('нет query и фильтров - ошибка фильтра', async () => {
        const { useCase } = setup();
        await expect(useCase.execute({ ...base, query: undefined })).rejects.toBeInstanceOf(
            CatalogFilterError,
        );
    });

    it('relax_hints только при total < 3 и при заданных фильтрах', async () => {
        const hints = { withoutFilter: { price_max: 7 }, unknownValues: {} };
        const few = setup({ data: { ...data(2), relaxHints: hints } });
        const out = await few.useCase.execute({ ...base, filters: { priceMax: 1 } });
        expect(out.relaxHints).toEqual(hints);
        expect(few.search.countRelaxHintsCalls).toHaveLength(1);

        const many = setup();
        const out2 = await many.useCase.execute({ ...base, filters: { priceMax: 1 } });
        expect(out2.relaxHints).toBeUndefined();
        expect(many.search.countRelaxHintsCalls).toHaveLength(0);

        const noFilters = setup({ data: data(2) });
        const out3 = await noFilters.useCase.execute(base);
        expect(out3.relaxHints).toBeUndefined();
    });

    it('skippedKind пробрасывается при kind=any и фильтре одного типа', async () => {
        const { useCase } = setup();
        const out = await useCase.execute({ ...base, filters: { level: ['БАК'] } });
        expect(out.skippedKind).toEqual({ kind: 'course', filter: 'level' });
    });

    it('запись без source_id не выдаётся', async () => {
        const d = data(3);
        const { useCase } = setup({
            data: { ...d, cards: [card(1), card(2, null), card(3)] },
            reranker: null,
        });
        const out = await useCase.execute({ ...base, limit: 3 });
        expect(out.results.map((r) => r.sourceId)).toEqual(['ПРГ-0001', 'ПРГ-0003']);
    });
});

describe('SearchCatalogUseCase: деградация', () => {
    it('ошибка эмбеддинга: BM25, degraded embedding, warning без текста запроса', async () => {
        const { useCase, search, warn } = setup({ embeddings: new ThrowingEmbedding() });
        const out = await useCase.execute(base);
        expect(search.findCandidatesCalls[0].queryVector).toBeNull();
        expect(out.degraded).toEqual(['embedding']);
        expect(out.results.length).toBeGreaterThan(0);
        expect(warn).toHaveBeenCalledTimes(1);
        const [payload, message] = warn.mock.calls[0] as unknown as [
            Record<string, unknown>,
            string,
        ];
        expect(payload.err).toBeInstanceOf(Error);
        expect(JSON.stringify([payload.step, message])).not.toContain('финансы');
        expect(JSON.stringify(Object.keys(payload))).not.toContain('query');
    });

    it('тайм-аут эмбеддинга: BM25 и degraded embedding', async () => {
        const { useCase, search } = setup({ embeddings: new HangingEmbedding() });
        const out = await useCase.execute(base);
        expect(search.findCandidatesCalls[0].queryVector).toBeNull();
        expect(out.degraded).toEqual(['embedding']);
    });

    it('ошибка реранкинга: порядок RRF и degraded rerank', async () => {
        const { useCase, warn } = setup({
            reranker: new FakeReranker('fail'),
            related: false,
        });
        const out = await useCase.execute(base);
        expect(out.results.map((r) => r.sourceId)).toEqual(['ПРГ-0001', 'ПРГ-0002', 'ПРГ-0003']);
        expect(out.degraded).toEqual(['rerank']);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('тайм-аут реранкинга: порядок RRF и degraded rerank', async () => {
        const { useCase } = setup({ reranker: new FakeReranker('timeout') });
        const out = await useCase.execute(base);
        expect(out.results[0].sourceId).toBe('ПРГ-0001');
        expect(out.degraded).toEqual(['rerank']);
    });

    it('нет ключа OpenRouter: оба шага пропущены, поиск работает', async () => {
        const { useCase, search } = setup({ embeddings: null, reranker: null });
        const out = await useCase.execute(base);
        expect(search.findCandidatesCalls[0].queryVector).toBeNull();
        expect(out.degraded).toEqual(['embedding', 'rerank']);
        expect(out.results).toHaveLength(3);
    });

    it('оба сбоя: оба шага в degraded, исключения нет', async () => {
        const { useCase } = setup({
            embeddings: new ThrowingEmbedding(),
            reranker: new FakeReranker('fail'),
        });
        const out = await useCase.execute(base);
        expect(out.degraded).toEqual(['embedding', 'rerank']);
    });
});

describe('SearchCatalogUseCase: карточка (details, цена)', () => {
    const rawDetails = {
        level: ' Бакалавриат ',
        governmentSupport: true,
        direction: 'Дизайн',
        directionCode: null,
        specialization: '   ',
        profile: null,
        qualificationDiploma: null,
        notes: 'а'.repeat(300),
        durations: ['4 года', null],
        admissionBases: ['11 классов'],
        offerNotes: null,
    };
    const run = async (
        cards: CardData[],
        kind: 'any' | 'program' = 'program',
    ): Promise<SearchCatalogResult> => {
        const d = data(cards.length);
        const { useCase } = setup({ data: { ...d, cards }, embeddings: null, reranker: null });
        return useCase.execute({ ...base, kind, limit: cards.length });
    };

    it('кладёт очищенные details только в карточки программ', async () => {
        const out = await run([{ ...card(1), details: rawDetails }]);
        expect(out.results[0].details).toEqual({
            level: 'Бакалавриат',
            government_support: true,
            direction: 'Дизайн',
            notes: `${'а'.repeat(199)}…`,
            durations: ['4 года'],
            admission_bases: ['11 классов'],
        });
    });

    it('программа без непустых полей - без ключа details; у курса details нет', async () => {
        const course: CardData = {
            ...card(2),
            kind: 'course',
            details: rawDetails,
        };
        const out = await run(
            [
                {
                    ...card(1),
                    details: {
                        ...rawDetails,
                        level: null,
                        governmentSupport: false,
                        direction: ' ',
                        notes: null,
                        durations: null,
                        admissionBases: null,
                    },
                },
                course,
            ],
            'any',
        );
        expect(out.results[0]).not.toHaveProperty('details');
        expect(out.results[1].kind).toBe('course');
        expect(out.results[1]).not.toHaveProperty('details');
    });

    it('цена: диапазон разных цен и одна сумма для равных', async () => {
        const out = await run([
            { ...card(1), priceMin: 180_000, priceMax: 240_000 },
            { ...card(2), priceMin: 150_000, priceMax: 150_000 },
        ]);
        expect(out.results[0].price).toBe('180 000–240 000 ₽ в год, первый год');
        expect(out.results[1].price).toBe('150 000 ₽ в год, первый год');
    });

    it('внутренний id и текст документа в карточку не попадают', async () => {
        const out = await run([{ ...card(1), details: rawDetails }]);
        const json = JSON.stringify(out.results[0]);
        expect(json).not.toContain('id-1');
        expect(json).not.toContain('Заголовок 1');
        expect(Object.keys(out.results[0])).not.toContain('id');
        expect(Object.keys(out.results[0])).not.toContain('summary');
    });
});

describe('SearchCatalogUseCase: подходящие курсы (D8)', () => {
    function courseCard(n: number): CardData {
        return {
            kind: 'course',
            id: `c-${String(n)}`,
            sourceId: `КРС-${String(n).padStart(4, '0')}`,
            title: `Курс ${String(n)}`,
            subtitle: 'Повышение квалификации · 72 ч',
            organisation: 'Синергия',
            formats: ['Онлайн'],
            priceMin: 9_000,
            priceMax: 9_000,
            summary: `Курс ${String(n)}\nО курсе: менеджмент`,
        };
    }
    function courseCandidate(n: number): RankedCandidate {
        return {
            kind: 'course',
            id: `c-${String(n)}`,
            rrfScore: 1 / n,
            summary: `Курс ${String(n)}`,
        };
    }
    const programCard = (n: number, levelCode: string, direction?: string): CardData => ({
        ...card(n),
        levelCode,
        ...(direction !== undefined
            ? {
                  details: {
                      level: null,
                      governmentSupport: null,
                      direction,
                      directionCode: null,
                      specialization: null,
                      profile: null,
                      qualificationDiploma: null,
                      notes: null,
                      durations: null,
                      admissionBases: null,
                      offerNotes: null,
                  },
              }
            : {}),
    });
    function withCourses(programs: CardData[], courseCount = 7): InMemoryCatalogSearchData {
        const courses = Array.from({ length: courseCount }, (_, i) => i + 1);
        return {
            candidates: programs.map((p) => ({
                kind: 'program' as const,
                id: p.id,
                rrfScore: 1,
                summary: p.summary,
            })),
            courseCandidates: courses.map(courseCandidate),
            filtered: programs.map((p) => ({ kind: 'program' as const, id: p.id })),
            cards: [...programs, ...courses.map(courseCard)],
            facets: { ...facets, total: programs.length },
        };
    }
    const input = (over: Partial<SearchCatalogInput> = {}): SearchCatalogInput => ({
        ...base,
        query: 'менеджмент',
        limit: 3,
        ...over,
    });

    it('бакалавриат по теме: до 5 курсов отдельным полем, results - только программы', async () => {
        const { useCase, search } = setup({
            data: withCourses([programCard(1, 'БАК'), programCard(2, 'БАК')]),
        });
        const out = await useCase.execute(input({ filters: { level: ['БАК'] } }));
        expect(out.results.every((r) => r.kind === 'program')).toBe(true);
        expect(out.relatedCourses).toHaveLength(5);
        expect(out.relatedCourses?.every((c) => c.kind === 'course')).toBe(true);
        expect(search.findCandidatesCalls).toHaveLength(2);
    });

    it('курсы ищутся без фильтров программ, цена не ограничивается, вектор запроса переиспользуется', async () => {
        const { useCase, search } = setup({ data: withCourses([programCard(1, 'БАК')]) });
        await useCase.execute(
            input({ filters: { level: ['БАК'], priceMax: 100, formatGroup: ['distance'] } }),
        );
        // порядок вызовов не фиксирован: подбор курсов идёт параллельно с основным поиском
        const main = search.findCandidatesCalls.find((c) => c.filter.kind !== 'course');
        const related = search.findCandidatesCalls.find((c) => c.filter.kind === 'course');
        if (main === undefined || related === undefined) throw new Error('нет вызовов');
        expect(main.filter.hasFilters).toBe(true);
        expect(related.filter.hasFilters).toBe(false);
        expect(related.query).toBe('менеджмент');
        expect(related.queryVector).not.toBeNull();
        expect(related.queryVector).toEqual(main.queryVector);
    });

    it('уровень не задан, найден бакалавриат: курсы без курсов из основной выдачи', async () => {
        const data0 = withCourses([programCard(1, 'БАК')]);
        const { useCase } = setup({
            data: {
                ...data0,
                candidates: [
                    ...(data0.candidates ?? []),
                    { kind: 'course', id: 'c-1', rrfScore: 0.5, summary: 'Курс 1' },
                ],
            },
        });
        const out = await useCase.execute(input({ limit: 5 }));
        expect(out.results.map((r) => r.sourceId)).toContain('КРС-0001');
        expect(out.relatedCourses).toBeDefined();
        const related = out.relatedCourses?.map((c) => c.sourceId) ?? [];
        expect(related).not.toContain('КРС-0001');
        expect(related.length).toBeGreaterThan(0);
    });

    it('СПО: курсы есть и с фильтром уровня, и без него', async () => {
        const { useCase } = setup({ data: withCourses([programCard(1, 'СПО')]) });
        const out = await useCase.execute(input({ filters: { level: ['СПО'] } }));
        expect(out.relatedCourses).toHaveLength(5);
        const found = await useCase.execute(input());
        expect(found.relatedCourses?.length).toBeGreaterThan(0);
    });

    it('kind=program без уровня: курсы есть', async () => {
        const { useCase } = setup({ data: withCourses([programCard(1, 'БАК')]) });
        const out = await useCase.execute(input({ kind: 'program' }));
        expect(out.relatedCourses).toHaveLength(5);
    });

    it('kind=course: поля нет', async () => {
        const { useCase } = setup({ data: withCourses([]) });
        const out = await useCase.execute(input({ kind: 'course' }));
        expect(out.relatedCourses).toBeUndefined();
    });

    it('тема без query - до трёх самых частых направлений найденных программ', async () => {
        const programs = [
            programCard(1, 'МАГ', 'Менеджмент'),
            programCard(2, 'МАГ', 'Менеджмент'),
            programCard(3, 'МАГ', 'Психология'),
            programCard(4, 'МАГ', 'Психология'),
            programCard(5, 'МАГ', 'Менеджмент'),
            programCard(6, 'МАГ', 'Право'),
            programCard(7, 'МАГ', 'Экономика'),
        ];
        const { useCase, search } = setup({ data: withCourses(programs) });
        const out = await useCase.execute({
            kind: 'any',
            filters: { level: ['МАГ'] },
            sort: 'title',
            limit: 7,
        });
        expect(out.relatedCourses).toBeDefined();
        const related = search.findCandidatesCalls[0];
        expect(related.filter.kind).toBe('course');
        expect(related.query).toBe('Менеджмент, Психология, Право');
        expect(related.queryVector).toBeNull();
    });

    it('нет query и нет направлений - тема из названий программ', async () => {
        const { useCase, search } = setup({ data: withCourses([programCard(1, 'БАК')]) });
        const out = await useCase.execute({
            kind: 'any',
            filters: { level: ['БАК'] },
            sort: 'title',
            limit: 3,
        });
        expect(out.relatedCourses?.length).toBeGreaterThan(0);
        expect(search.findCandidatesCalls[0].query).toBe(programCard(1, 'БАК').title);
    });

    it('курсов нет в каталоге - поля нет', async () => {
        const { useCase } = setup({
            data: withCourses([programCard(1, 'БАК')], 0),
        });
        const out = await useCase.execute(input({ filters: { level: ['БАК'] } }));
        expect(out.relatedCourses).toBeUndefined();
    });

    it('сбой подбора курсов не меняет основную выдачу', async () => {
        const data1 = withCourses([programCard(1, 'БАК'), programCard(2, 'БАК')]);
        const ok = await setup({ data: data1 }).useCase.execute(
            input({ filters: { level: ['БАК'] } }),
        );
        const failed = await setup({
            data: data1,
            relatedReranker: new FakeReranker('fail'),
        }).useCase.execute(input({ filters: { level: ['БАК'] } }));
        expect(failed.relatedCourses).toHaveLength(3);
        expect(failed.results).toEqual(ok.results);
        expect(failed.total).toBe(ok.total);
        expect(failed.degraded).toEqual(ok.degraded);
    });

    it('нет реранкинга - ближайшие курсы по порядку поиска', async () => {
        const { useCase } = setup({
            data: withCourses([programCard(1, 'БАК')]),
            reranker: null,
        });
        const out = await useCase.execute(input({ filters: { level: ['БАК'] } }));
        expect(out.relatedCourses).toHaveLength(3);
    });
});
