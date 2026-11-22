export interface EmbedResult {
    readonly vectors: number[][];
    readonly totalTokens: number;
}

/** Эмбеддинги батча текстов; порядок векторов совпадает с порядком текстов. */
export abstract class EmbeddingClientPort {
    abstract embed(texts: readonly string[]): Promise<EmbedResult>;
}
