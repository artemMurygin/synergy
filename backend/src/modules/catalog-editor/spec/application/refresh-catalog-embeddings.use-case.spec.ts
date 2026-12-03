import { describe, expect, it, vi, type Mock } from 'vitest';
import type { ComputeEmbeddingsUseCase } from '../../../price-policy-rag/application/use-cases/compute-embeddings.use-case';
import type { EmbeddingsSummary } from '../../../price-policy-rag/domain/load-report';
import { RefreshCatalogEmbeddingsUseCase } from '../../application/use-cases/refresh-catalog-embeddings.use-case';

const make = (
    summary: EmbeddingsSummary,
): {
    execute: Mock<ComputeEmbeddingsUseCase['execute']>;
    useCase: RefreshCatalogEmbeddingsUseCase;
} => {
    const execute = vi.fn<ComputeEmbeddingsUseCase['execute']>().mockResolvedValue(summary);
    const useCase = new RefreshCatalogEmbeddingsUseCase({
        execute,
    } as unknown as ComputeEmbeddingsUseCase);
    return { execute, useCase };
};

describe('RefreshCatalogEmbeddingsUseCase', () => {
    it('считает эмбеддинги указанной моделью и возвращает итог', async () => {
        const summary = { reused: 0, computed: 3, remaining: 0, totalTokens: 90 };
        const { execute, useCase } = make(summary);

        await expect(useCase.execute({ model: 'm1' })).resolves.toEqual(summary);
        expect(execute).toHaveBeenCalledWith({ model: 'm1' });
    });

    it('бросает ошибку при error в итоге, чтобы очередь повторила задачу', async () => {
        const { useCase } = make({
            reused: 0,
            computed: 1,
            remaining: 2,
            totalTokens: 10,
            error: 'rate limit',
        });

        await expect(useCase.execute({ model: 'm1' })).rejects.toThrow('rate limit');
    });

    it('пробрасывает исключение расчёта', async () => {
        const execute = vi.fn().mockRejectedValue(new Error('db down'));
        const useCase = new RefreshCatalogEmbeddingsUseCase({
            execute,
        } as unknown as ComputeEmbeddingsUseCase);

        await expect(useCase.execute({ model: 'm1' })).rejects.toThrow('db down');
    });
});
