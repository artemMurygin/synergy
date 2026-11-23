export interface RerankScore {
    /** Индекс документа во входном массиве. */
    readonly index: number;
    readonly score: number;
}

/** Реранкинг документов относительно запроса; результат отсортирован по убыванию score. */
export abstract class RerankerPort {
    abstract rerank(
        query: string,
        documents: readonly string[],
        topN: number,
        signal: AbortSignal,
    ): Promise<RerankScore[]>;
}
