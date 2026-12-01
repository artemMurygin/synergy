import type { PinoLogger } from 'nestjs-pino';
import type { CatalogSearchQueryPort } from '../domain/ports/catalog-search-query.port';
import type { RerankerPort } from '../domain/ports/reranker.port';
import type { CatalogCard } from '../domain/search/catalog-card';
import { CatalogFilter } from '../domain/search/catalog-filter';
import { buildCards } from './build-cards';
import { withTimeout } from './with-timeout';

export interface RelatedCoursesOptions {
    readonly embeddingModel: string;
    /** Максимум курсов в ответе (relatedCoursesLimit). */
    readonly limit: number;
    /** Порог близости реранкера (relatedCoursesMinScore). */
    readonly minScore: number;
    /** Тайм-аут подбора целиком, мс. */
    readonly timeoutMs: number;
    /** Сколько кандидатов идёт в реранкинг. */
    readonly candidates: number;
}

export interface FindRelatedCoursesInput {
    readonly topic: string;
    /** Вектор запроса основной выдачи; null - только BM25. */
    readonly queryVector: readonly number[] | null;
    /** Внутренние id записей основной выдачи. */
    readonly excludeIds: readonly string[];
}

/**
 * Подходящие курсы к высшему образованию (D8): курсы по теме без фильтров программ,
 * реранкинг, порог, лимит. Любой сбой и отсутствие реранкинга дают пустой список.
 */
export class RelatedCoursesFinder {
    constructor(
        private readonly search: CatalogSearchQueryPort,
        /** null - нет ключа OpenRouter: курсов нет. */
        private readonly reranker: RerankerPort | null,
        private readonly logger: PinoLogger,
        private readonly options: RelatedCoursesOptions,
    ) {
        this.logger.setContext(RelatedCoursesFinder.name);
    }

    async find(input: FindRelatedCoursesInput): Promise<readonly CatalogCard[]> {
        const topic = input.topic.trim();
        if (topic === '' || this.reranker === null) return [];
        const reranker = this.reranker;
        try {
            return await withTimeout(this.options.timeoutMs, async (signal) => {
                const filter = CatalogFilter.create('course', {}, topic);
                const found = await this.search.findCandidates(
                    filter,
                    topic,
                    input.queryVector,
                    this.options.embeddingModel,
                    this.options.candidates,
                );
                const excluded = new Set(input.excludeIds);
                const candidates = found.filter((item) => !excluded.has(item.id));
                if (candidates.length === 0) return [];

                const scores = await reranker.rerank(
                    topic,
                    candidates.map((item) => item.summary),
                    candidates.length,
                    signal,
                );
                const refs = [...scores]
                    .filter(
                        (item) =>
                            item.index < candidates.length && item.score >= this.options.minScore,
                    )
                    .sort((a, b) => b.score - a.score)
                    .slice(0, this.options.limit)
                    .map((item) => candidates[item.index]);
                if (refs.length === 0) return [];

                const data = await this.search.loadCards(refs, filter);
                return buildCards(refs, data, topic);
            });
        } catch (err) {
            this.logger.warn({ step: 'related-courses', err }, 'Подходящие курсы недоступны');
            return [];
        }
    }
}
