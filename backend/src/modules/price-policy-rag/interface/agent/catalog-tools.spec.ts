import { describe, expect, it } from 'vitest';
import type { CatalogCard } from '../../domain/search/catalog-card';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import type { GetCatalogDetailsUseCase } from '../../application/use-cases/get-catalog-details.use-case';
import type {
    SearchCatalogResult,
    SearchCatalogUseCase,
} from '../../application/use-cases/search-catalog.use-case';
import { DetailsAllMultipleIdsError } from '../../domain/errors';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import { createCatalogTools } from './catalog-tools';

const ctx = {} as AgentRunContext;
const tools = (
    search: Partial<SearchCatalogUseCase>,
    details: Partial<GetCatalogDetailsUseCase> = {},
    limits: { responseMaxChars?: number; detailsAllResponseMaxChars?: number } = {},
): ReturnType<typeof createCatalogTools> =>
    createCatalogTools(
        {
            search: search as SearchCatalogUseCase,
            details: details as GetCatalogDetailsUseCase,
            responseMaxChars: limits.responseMaxChars ?? 10_000,
            detailsAllResponseMaxChars: limits.detailsAllResponseMaxChars ?? 20_000,
        },
        ctx,
    );

describe('createCatalogTools', () => {
    it('ошибка валидации возвращается текстом с допустимыми значениями', async () => {
        const out = await tools({}).search_catalog.invoke({
            filters: { format_group: ['XXX'] },
        });
        expect(out).toContain('distance');
    });

    it('неизвестный код справочника: текст ошибки use case с допустимыми кодами', async () => {
        const out = await tools({
            execute: () =>
                Promise.reject(
                    new CatalogFilterError(
                        'filters.level: недопустимое значение «XXX». Допустимо: БАК, МАГ.',
                    ),
                ),
        }).search_catalog.invoke({ filters: { level: ['XXX'] } });
        expect(out).toContain('БАК');
    });

    it('доменная ошибка возвращается текстом, а не исключением', async () => {
        const out = await tools({
            execute: () => Promise.reject(new CatalogFilterError('нужен запрос или фильтр')),
        }).search_catalog.invoke({ limit: 3 });
        expect(out).toContain('нужен запрос или фильтр');
    });

    it('неизвестная ошибка пробрасывается', async () => {
        await expect(
            tools({ execute: () => Promise.reject(new Error('db down')) }).search_catalog.invoke({
                query: 'x',
            }),
        ).rejects.toThrow('db down');
    });

    describe('search_catalog: бюджет с details', () => {
        const fullCard = (i: number): CatalogCard => ({
            kind: 'program',
            sourceId: `ПРГ-${String(i).padStart(4, '0')}`,
            title: `Экономика ${String(i)} — Финансы`,
            subtitle: 'Бакалавриат · 38.03.01',
            organisation: 'Синергия',
            formats: ['Дистанционная', 'Очная'],
            formatsShort: ['Дистанционно', 'Очно'],
            price: '180 000–240 000 ₽ в год, первый год',
            why: 'о программе '.repeat(7).trim(),
            details: {
                level: 'Бакалавриат',
                government_support: true,
                direction: 'Направление подготовки',
                direction_code: '38.03.01',
                specialization: 'Специализация программы',
                profile: 'Профиль программы',
                qualification_diploma: 'Бакалавр экономики',
                notes: 'н'.repeat(200),
                durations: ['4 года', '3 года 6 месяцев'],
                admission_bases: ['11 классов', 'СПО'],
                offer_notes: ['п'.repeat(200)],
            },
        });
        const facetValues = (n: number): { value: string; count: number }[] =>
            Array.from({ length: n }, (_, i) => ({ value: `Значение ${String(i)}`, count: i }));
        const outcome = (n: number): SearchCatalogResult => ({
            results: Array.from({ length: n }, (_, i) => fullCard(i + 1)),
            total: n,
            facets: {
                kind: facetValues(2),
                level: facetValues(5),
                formatGroup: facetValues(4),
                organisation: facetValues(10),
                courseKind: facetValues(0),
            },
            degraded: [],
            timings: { embeddingMs: 0, facetsMs: 0, sqlMs: 0, rerankMs: 0, totalMs: 0 },
        });
        const run = async (n: number, max: number): Promise<Record<string, unknown>> => {
            const search = tools(
                { execute: () => Promise.resolve(outcome(n)) },
                {},
                { responseMaxChars: max },
            );
            const text = await search.search_catalog.invoke({ query: 'x' });
            return JSON.parse(text) as Record<string, unknown>;
        };

        it('10 карточек программ с полными details и фасетами помещаются в 12 000 без усечения', async () => {
            const out = await run(10, 12_000);
            expect(out.truncated).toBeUndefined();
            expect(out.results).toHaveLength(10);
            expect((out.results as { details: unknown }[])[9].details).toBeDefined();
        });

        it('при превышении бюджета карточки отбрасываются с конца с пометкой', async () => {
            const out = await run(10, 6000);
            expect(out.truncated).toBe(true);
            expect((out.results as unknown[]).length).toBeLessThan(10);
            expect(out.shown).toBe((out.results as unknown[]).length);
        });
    });

    describe('search_catalog: formats_short и related_courses', () => {
        const card = (id: string, kind: 'program' | 'course'): CatalogCard => ({
            kind,
            sourceId: id,
            title: `Запись ${id}`,
            subtitle: 'Бакалавриат',
            organisation: 'Синергия',
            formats: ['Дистанционная', 'Очная'],
            formatsShort: ['Дистанционно', 'Очно'],
            price: '100 000 ₽',
            why: 'о программе',
        });
        const base = {
            total: 1,
            facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
            degraded: [],
            timings: { embeddingMs: 0, facetsMs: 0, sqlMs: 0, rerankMs: 0, totalMs: 0 },
        };
        const call = async (outcome: SearchCatalogResult): Promise<Record<string, unknown>> => {
            const text = await tools({
                execute: () => Promise.resolve(outcome),
            }).search_catalog.invoke({
                query: 'x',
            });
            return JSON.parse(text) as Record<string, unknown>;
        };

        it('карточка содержит formats_short рядом с полными formats', async () => {
            const out = await call({ ...base, results: [card('ПРГ-0001', 'program')] });
            const first = (out.results as Record<string, unknown>[])[0];
            expect(first.formats).toEqual(['Дистанционная', 'Очная']);
            expect(first.formats_short).toEqual(['Дистанционно', 'Очно']);
        });

        it('related_courses выводится карточками курсов', async () => {
            const out = await call({
                ...base,
                results: [card('ПРГ-0001', 'program')],
                relatedCourses: [card('КРС-0001', 'course')],
            });
            const related = out.related_courses as Record<string, unknown>[];
            expect(related).toHaveLength(1);
            expect(related[0]).toMatchObject({
                kind: 'course',
                source_id: 'КРС-0001',
                formats_short: ['Дистанционно', 'Очно'],
            });
        });

        it('общего числа записей и количеств по фасетам в ответе нет, есть has_more', async () => {
            const out = await call({
                ...base,
                total: 268,
                facets: { ...base.facets, level: [{ value: 'БАК', count: 268 }] },
                results: [card('ПРГ-0001', 'program')],
            });
            expect(JSON.stringify(out)).not.toContain('268');
            expect(out).not.toHaveProperty('total');
            expect(out.has_more).toBe(true);
            expect(out.facets).toMatchObject({ level: ['БАК'] });
        });

        it('все записи показаны - has_more false', async () => {
            const out = await call({ ...base, results: [card('ПРГ-0001', 'program')] });
            expect(out.has_more).toBe(false);
        });

        it('без relatedCourses поля related_courses нет', async () => {
            const out = await call({ ...base, results: [card('ПРГ-0001', 'program')] });
            expect(out).not.toHaveProperty('related_courses');
        });

        it('описание инструмента упоминает formats_short и related_courses', () => {
            const description = tools({}).search_catalog.description;
            expect(description).toContain('formats_short');
            expect(description).toContain('related_courses');
        });
    });

    describe('get_details', () => {
        const record = (sections: Record<string, unknown>): unknown => ({
            entity: 'program',
            id: 'ПРГ-0001',
            sections,
        });

        it("принимает fields: 'all' и передаёт в use case", async () => {
            let received: unknown;
            const out = await tools(
                {},
                {
                    execute: (input) => {
                        received = input;
                        return Promise.resolve({
                            records: [record({ overview: { title: 'A' } })] as never,
                            notFound: [],
                        });
                    },
                },
            ).get_details.invoke({ entity: 'program', ids: ['ПРГ-0001'], fields: 'all' });
            expect(received).toMatchObject({ fields: 'all' });
            expect(out).toContain('ПРГ-0001');
        });

        it('принимает список разделов, в том числе новые', async () => {
            const out = await tools(
                {},
                {
                    execute: () =>
                        Promise.resolve({
                            records: [record({ overview: {}, goals: 'цели' })] as never,
                            notFound: [],
                        }),
                },
            ).get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: ['goals', 'freshman_kit'],
            });
            expect(out).toContain('цели');
        });

        it('пустой список и лишние элементы отклоняются текстом', async () => {
            const t = tools({}, {});
            const empty = await t.get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: [],
            });
            expect(empty).toContain('Неверный вход');
            const bad = await t.get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: 'some',
            });
            expect(bad).toContain('Неверный вход');
        });

        it("ошибка 'all' с двумя id возвращается текстом", async () => {
            const out = await tools(
                {},
                { execute: () => Promise.reject(new DetailsAllMultipleIdsError(2)) },
            ).get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001', 'ПРГ-0002'],
                fields: 'all',
            });
            expect(out).toContain('одной записи');
        });

        it("бюджет 'all' 20 000: большой ответ не усекается 12 000, overview и prices целы", async () => {
            const big = 'я'.repeat(14_000);
            const execute = (): Promise<never> =>
                Promise.resolve({
                    records: [record({ overview: { title: 'A' }, prices: [{ a: 1 }], about: big })],
                    notFound: [],
                } as never);
            const all = await tools({}, { execute }).get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: 'all',
            });
            expect(all).not.toContain('truncated');
            const some = await tools({}, { execute }).get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: ['about'],
            });
            expect(some).toContain('truncated');
        });

        it("длинный ответ 'all' усекается с пометкой, overview и prices целы", async () => {
            const execute = (): Promise<never> =>
                Promise.resolve({
                    records: [
                        record({
                            overview: { title: 'A' },
                            prices: [{ a: 1 }],
                            about: 'я'.repeat(30_000),
                        }),
                    ],
                    notFound: [],
                } as never);
            const out = await tools({}, { execute }).get_details.invoke({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: 'all',
            });
            expect(out.length).toBeLessThanOrEqual(20_000);
            expect(out).toContain('усечено');
            expect(out).toContain('"title":"A"');
        });
    });
});
