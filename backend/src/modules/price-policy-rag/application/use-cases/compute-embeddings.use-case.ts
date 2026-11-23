import type { EmbeddingsSummary } from '../../domain/load-report';
import { type CatalogStorePort, type DocumentToEmbed } from '../../domain/ports/catalog-store.port';
import { type EmbeddingClientPort } from '../../domain/ports/embedding-client.port';

export const EMBEDDING_BATCH_SIZE = 32;
export const MAX_SUMMARY_LENGTH = 24_000;

export interface ComputeEmbeddingsInput {
    readonly model: string;
}

export type ComputeEmbeddingsResult = EmbeddingsSummary;

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Расчёт недостающих эмбеддингов (D11): батчи по 32, запись сразу после ответа,
 * остановка на первой ошибке батча. Данные каталога не откатываются.
 */
export class ComputeEmbeddingsUseCase {
    constructor(
        private readonly store: CatalogStorePort,
        private readonly client: EmbeddingClientPort,
    ) {}

    async execute(input: ComputeEmbeddingsInput): Promise<ComputeEmbeddingsResult> {
        const pending = await this.store.findDocumentsWithoutEmbedding(input.model);
        const eligible: DocumentToEmbed[] = [];
        const tooLong: string[] = [];
        for (const doc of pending) {
            if (doc.summary.length > MAX_SUMMARY_LENGTH) {
                tooLong.push(`${doc.ownerType} ${doc.ownerId}`);
            } else {
                eligible.push(doc);
            }
        }
        const skippedError =
            tooLong.length > 0
                ? `summary длиннее ${String(MAX_SUMMARY_LENGTH)} символов, пропущено: ${tooLong.join(', ')}`
                : undefined;

        let computed = 0;
        let totalTokens = 0;
        for (let start = 0; start < eligible.length; start += EMBEDDING_BATCH_SIZE) {
            const batch = eligible.slice(start, start + EMBEDDING_BATCH_SIZE);
            try {
                const { vectors, totalTokens: tokens } = await this.client.embed(
                    batch.map((doc) => doc.summary),
                );
                totalTokens += tokens;
                await this.store.saveEmbeddings(
                    input.model,
                    batch.map((doc, index) => ({
                        ownerType: doc.ownerType,
                        ownerId: doc.ownerId,
                        contentHash: doc.contentHash,
                        vector: vectors[index] ?? [],
                    })),
                );
                computed += batch.length;
            } catch (error) {
                return {
                    reused: 0,
                    computed,
                    remaining: pending.length - computed,
                    totalTokens,
                    error: [messageOf(error), skippedError].filter(Boolean).join('; '),
                };
            }
        }
        return {
            reused: 0,
            computed,
            remaining: pending.length - computed,
            totalTokens,
            ...(skippedError === undefined ? {} : { error: skippedError }),
        };
    }
}
