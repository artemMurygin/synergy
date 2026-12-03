import type { PinoLogger } from 'nestjs-pino';
import type { CatalogSearchQueryPort } from '../domain/ports/catalog-search-query.port';
import type { CatalogDictionaryReaderPort } from '../domain/ports/catalog-dictionary-reader.port';
import type { RerankerPort } from '../domain/ports/reranker.port';
import type { CatalogCard } from '../domain/search/catalog-card';
import { CatalogFilter } from '../domain/search/catalog-filter';
import type { RankedCandidate } from '../domain/search/rrf';
import { buildCards } from './build-cards';
import { withTimeout } from './with-timeout';

export interface RelatedCoursesOptions {
    readonly embeddingModel: string;
    /** Максимум курсов в ответе (relatedCoursesLimit). */
    readonly limit: number;
    /** Сколько ближайших курсов отдать, если порог не прошёл ни один или нет реранкинга. */
    readonly fallbackLimit: number;
    /** Порог близости реранкера (relatedCoursesMinScore). */
    readonly minScore: number;
    /** Тайм-аут реранкинга, мс. */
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
 * Подходящие курсы к запросу о программах (D8): курсы по теме без фильтров программ, реранкинг,
 * порог, лимит. Курсы нужны всегда: если порог не прошёл никто - ближайшие по оценке, если
 * реранкинга нет - первые в порядке поиска. Сбой самого поиска курсов даёт пустой список.
 */
export class RelatedCoursesFinder {
    constructor(
        private readonly search: CatalogSearchQueryPort,
        private readonly dictionaries: CatalogDictionaryReaderPort,
        /** null - нет ключа OpenRouter: порядок поиска. */
        private readonly reranker: RerankerPort | null,
        private readonly logger: PinoLogger,
        private readonly options: RelatedCoursesOptions,
    ) {
        this.logger.setContext(RelatedCoursesFinder.name);
    }

    async find(input: FindRelatedCoursesInput): Promise<readonly CatalogCard[]> {
        const topic = input.topic.trim();
        if (topic === '') return [];
        try {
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
            const refs = await this.pick(topic, candidates);
            if (refs.length === 0) return [];

            const data = await this.search.loadCards(refs, filter);
            const { formatGroups } = await this.dictionaries.read();
            return buildCards(refs, data, topic, formatGroups);
        } catch (err) {
            this.logger.warn({ step: 'related-courses', err }, 'Подходящие курсы недоступны');
            return [];
        }
    }

    private async pick(
        topic: string,
        candidates: readonly RankedCandidate[],
    ): Promise<readonly RankedCandidate[]> {
        const { reranker } = this;
        const { limit, fallbackLimit, minScore, timeoutMs } = this.options;
        if (candidates.length === 0) return [];
        if (reranker === null) return candidates.slice(0, fallbackLimit);
        try {
            const scores = await withTimeout(timeoutMs, (signal) =>
                reranker.rerank(
                    topic,
                    candidates.map((item) => item.summary),
                    candidates.length,
                    signal,
                ),
            );
            const ranked = scores
                .filter((item) => item.index < candidates.length)
                .sort((a, b) => b.score - a.score);
            const close = ranked.filter((item) => item.score >= minScore);
            const chosen =
                close.length > 0 ? close.slice(0, limit) : ranked.slice(0, fallbackLimit);
            return chosen.map((item) => candidates[item.index]);
        } catch (err) {
            this.logger.warn(
                { step: 'related-courses', err },
                'Реранкинг подходящих курсов недоступен, порядок поиска',
            );
            return candidates.slice(0, fallbackLimit);
        }
    }
}
