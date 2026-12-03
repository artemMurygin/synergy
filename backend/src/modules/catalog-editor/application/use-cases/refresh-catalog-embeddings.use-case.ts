import type { ComputeEmbeddingsUseCase } from '../../../price-policy-rag/application/use-cases/compute-embeddings.use-case';
import type { EmbeddingsSummary } from '../../../price-policy-rag/domain/load-report';

export interface RefreshCatalogEmbeddingsInput {
    readonly model: string;
}

/**
 * Расчёт недостающих эмбеддингов после правок (D8). `ComputeEmbeddingsUseCase` возвращает
 * ошибку батча в итоге, а не бросает: здесь она становится исключением, и BullMQ повторяет
 * задачу с экспоненциальной задержкой (оставшиеся документы досчитаются при повторе).
 */
export class RefreshCatalogEmbeddingsUseCase {
    constructor(private readonly computeEmbeddings: ComputeEmbeddingsUseCase) {}

    async execute(input: RefreshCatalogEmbeddingsInput): Promise<EmbeddingsSummary> {
        const summary = await this.computeEmbeddings.execute({ model: input.model });
        if (summary.error !== undefined) {
            throw new Error(`Расчёт эмбеддингов прерван: ${summary.error}`);
        }
        return summary;
    }
}
