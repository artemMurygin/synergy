export interface EmbedResult {
    readonly vectors: number[][];
    readonly totalTokens: number;
}

/** Эмбеддинги батча текстов; порядок векторов совпадает с порядком текстов. */
export abstract class EmbeddingClientPort {
    /** При срабатывании `signal` бросает EmbeddingAbortedError без повторов. */
    abstract embed(texts: readonly string[], signal?: AbortSignal): Promise<EmbedResult>;
}
