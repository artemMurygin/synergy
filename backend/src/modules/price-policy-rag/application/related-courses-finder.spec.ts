import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';

import { RerankerPort, type RerankScore } from '../domain/ports/reranker.port';
import type { CardData } from '../domain/search/catalog-card';
import type { RankedCandidate } from '../domain/search/rrf';
import { RelatedCoursesFinder } from './related-courses-finder';
import {
    FakeReranker,
    InMemoryCatalogSearchQuery,
    type InMemoryCatalogSearchData,
} from './search-test-doubles';

const MODEL = 'm';

function candidate(n: number): RankedCandidate {
    return { kind: 'course', id: `c-${String(n)}`, rrfScore: 1 / n, summary: `Курс ${String(n)}` };
}

function course(n: number): CardData {
    return {
        kind: 'course',
        id: `c-${String(n)}`,
        sourceId: `КРС-${String(n).padStart(4, '0')}`,
        title: `Курс ${String(n)}`,
        subtitle: 'Повышение квалификации · 72 ч',
        organisation: 'Синергия',
        formats: ['Онлайн'],
        formatItems: [{ code: 'course_online', name: 'Онлайн' }],
        priceMin: 10_000,
        priceMax: 10_000,
        summary: `Курс ${String(n)}\nО курсе: менеджмент`,
    };
}

/** Реранкер с заданными оценками по индексу документа. */
class ScoredReranker extends RerankerPort {
    calls = 0;
    constructor(private readonly scores: readonly number[]) {
        super();
    }
    rerank(_q: string, documents: readonly string[]): Promise<RerankScore[]> {
        this.calls += 1;
        return Promise.resolve(
            documents
                .map((_, index) => ({ index, score: this.scores[index] ?? 0 }))
                .sort((a, b) => b.score - a.score),
        );
    }
}

function setup(
    options: {
        count?: number;
        reranker?: RerankerPort | null;
        minScore?: number;
        limit?: number;
        timeoutMs?: number;
        data?: InMemoryCatalogSearchData;
    } = {},
): {
    finder: RelatedCoursesFinder;
    search: InMemoryCatalogSearchQuery;
    reranker: RerankerPort | null;
} {
    const count = options.count ?? 8;
    const nums = Array.from({ length: count }, (_, i) => i + 1);
    const search = new InMemoryCatalogSearchQuery(
        options.data ?? { candidates: nums.map(candidate), cards: nums.map(course) },
    );
    const reranker =
        options.reranker === undefined ? new FakeReranker('reverse') : options.reranker;
    const finder = new RelatedCoursesFinder(
        search,
        reranker,
        new PinoLogger({ pinoHttp: { level: 'silent' } }),
        {
            embeddingModel: MODEL,
            limit: options.limit ?? 5,
            minScore: options.minScore ?? 0.3,
            timeoutMs: options.timeoutMs ?? 50,
            candidates: 30,
        },
    );
    return { finder, search, reranker };
}

describe('RelatedCoursesFinder', () => {
    it('возвращает не больше лимита карточек курсов с formatsShort', async () => {
        const { finder } = setup();
        const cards = await finder.find({ topic: 'менеджмент', queryVector: null, excludeIds: [] });
        expect(cards).toHaveLength(5);
        expect(cards.every((c) => c.kind === 'course')).toBe(true);
        expect(cards[0].formatsShort).toEqual(['Дистанционно']);
    });

    it('ищет только курсы без фильтров программ', async () => {
        const { finder, search } = setup();
        await finder.find({ topic: 'менеджмент', queryVector: null, excludeIds: [] });
        const call = search.findCandidatesCalls[0];
        expect(call.filter.kind).toBe('course');
        expect(call.filter.hasFilters).toBe(false);
        expect(call.query).toBe('менеджмент');
    });

    it('переиспользует вектор запроса', async () => {
        const { finder, search } = setup();
        await finder.find({ topic: 'менеджмент', queryVector: [0.1, 0.2], excludeIds: [] });
        expect(search.findCandidatesCalls[0].queryVector).toEqual([0.1, 0.2]);
        expect(search.findCandidatesCalls[0].embeddingModel).toBe(MODEL);
    });

    it('отбрасывает курсы ниже порога', async () => {
        // кандидаты c-1..c-4, оценки по индексу документа
        const reranker = new ScoredReranker([0.9, 0.29, 0.3, 0.1]);
        const { finder } = setup({ count: 4, reranker });
        const cards = await finder.find({ topic: 'x', queryVector: null, excludeIds: [] });
        expect(cards.map((c) => c.sourceId)).toEqual(['КРС-0001', 'КРС-0003']);
    });

    it('ни один курс не достиг порога - пусто', async () => {
        const { finder } = setup({ count: 3, reranker: new ScoredReranker([0.1, 0.2, 0.05]) });
        expect(await finder.find({ topic: 'x', queryVector: null, excludeIds: [] })).toEqual([]);
    });

    it('исключает курсы основной выдачи до реранкинга', async () => {
        const reranker = new FakeReranker('reverse');
        const { finder } = setup({ count: 6, reranker });
        const cards = await finder.find({
            topic: 'x',
            queryVector: null,
            excludeIds: ['c-6', 'c-5'],
        });
        expect(cards.map((c) => c.sourceId)).not.toContain('КРС-0006');
        expect(cards.map((c) => c.sourceId)).not.toContain('КРС-0005');
        expect(reranker.calls[0].documents).toHaveLength(4);
        expect(cards).toHaveLength(4);
    });

    it('нет темы - пусто, поиск не выполняется', async () => {
        const { finder, search } = setup();
        expect(await finder.find({ topic: '  ', queryVector: null, excludeIds: [] })).toEqual([]);
        expect(search.findCandidatesCalls).toHaveLength(0);
    });

    it('нет реранкинга - пусто', async () => {
        const { finder, search } = setup({ reranker: null });
        expect(await finder.find({ topic: 'x', queryVector: null, excludeIds: [] })).toEqual([]);
        expect(search.findCandidatesCalls).toHaveLength(0);
    });

    it('сбой реранкинга - пусто, исключения нет', async () => {
        const { finder } = setup({ reranker: new FakeReranker('fail') });
        expect(await finder.find({ topic: 'x', queryVector: null, excludeIds: [] })).toEqual([]);
    });

    it('тайм-аут реранкинга - пусто', async () => {
        const { finder } = setup({ reranker: new FakeReranker('timeout'), timeoutMs: 20 });
        expect(await finder.find({ topic: 'x', queryVector: null, excludeIds: [] })).toEqual([]);
    });

    it('кандидатов нет - реранкер не вызывается', async () => {
        const reranker = new FakeReranker('reverse');
        const { finder } = setup({ count: 0, reranker });
        expect(await finder.find({ topic: 'x', queryVector: null, excludeIds: [] })).toEqual([]);
        expect(reranker.calls).toHaveLength(0);
    });
});
