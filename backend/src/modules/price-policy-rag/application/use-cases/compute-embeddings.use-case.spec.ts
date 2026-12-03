import { describe, expect, it } from 'vitest';

import type { CatalogPlan } from '../../domain/catalog-plan';
import { contentHashOf, type SearchDocumentDraft } from '../../domain/search-document';
import { FakeEmbeddingClient, InMemoryCatalogStore } from '../test-doubles';
import { ComputeEmbeddingsUseCase } from './compute-embeddings.use-case';

const MODEL = 'openai/text-embedding-3-small';

function planWithDocuments(summaries: readonly string[]): CatalogPlan {
    const searchDocuments: SearchDocumentDraft[] = summaries.map((summary, index) => ({
        ownerType: 'program',
        ownerId: `p-${String(index).padStart(3, '0')}`,
        summary,
        contentHash: contentHashOf(summary),
    }));
    return {
        organisations: [],
        qualificationProjects: [],
        programInfos: [],
        programs: [],
        programOffers: [],
        offerPrices: [],
        programExams: [],
        courseInfos: [],
        courses: [],
        courseOffers: [],
        coursePrices: [],
        searchDocuments,
        warnings: [],
    };
}

async function storeWith(summaries: readonly string[]): Promise<InMemoryCatalogStore> {
    const store = new InMemoryCatalogStore();
    await store.writePlan(planWithDocuments(summaries), {
        replace: false,
        embeddingModel: MODEL,
        overwriteEdits: false,
    });
    return store;
}

const seventy = Array.from({ length: 70 }, (_, i) => `Программа номер ${String(i)}`);

describe('ComputeEmbeddingsUseCase', () => {
    it('70 документов: 3 вызова (32/32/6), все записаны', async () => {
        const store = await storeWith(seventy);
        const client = new FakeEmbeddingClient();
        const result = await new ComputeEmbeddingsUseCase(store, client).execute({ model: MODEL });

        expect(client.batches.map((b) => b.length)).toEqual([32, 32, 6]);
        expect(result.computed).toBe(70);
        expect(result.remaining).toBe(0);
        expect(result.totalTokens).toBe(700);
        expect(result.error).toBeUndefined();
        expect(store.embeddedCount(MODEL)).toBe(70);
    });

    it('сбой на 2-м вызове: computed 32, remaining 38, первый батч сохранён; повтор досчитывает', async () => {
        const store = await storeWith(seventy);
        const failing = new FakeEmbeddingClient({ failOnCalls: [2] });
        const first = await new ComputeEmbeddingsUseCase(store, failing).execute({ model: MODEL });

        expect(first.computed).toBe(32);
        expect(first.remaining).toBe(38);
        expect(first.error).toBeDefined();
        expect(failing.batches).toHaveLength(2);
        expect(store.embeddedCount(MODEL)).toBe(32);

        const client = new FakeEmbeddingClient();
        const second = await new ComputeEmbeddingsUseCase(store, client).execute({ model: MODEL });
        expect(client.batches.map((b) => b.length)).toEqual([32, 6]);
        expect(second.computed).toBe(38);
        expect(second.remaining).toBe(0);
        expect(store.embeddedCount(MODEL)).toBe(70);
    });

    it('нет документов без эмбеддинга: 0 вызовов', async () => {
        const store = await storeWith([]);
        const client = new FakeEmbeddingClient();
        const result = await new ComputeEmbeddingsUseCase(store, client).execute({ model: MODEL });

        expect(client.batches).toHaveLength(0);
        expect(result).toMatchObject({ computed: 0, remaining: 0, totalTokens: 0 });
    });

    it('summary длиннее 24 000 символов пропускается с ошибкой, остальные считаются', async () => {
        const store = await storeWith(['короткая', 'x'.repeat(24_001), 'вторая']);
        const client = new FakeEmbeddingClient();
        const result = await new ComputeEmbeddingsUseCase(store, client).execute({ model: MODEL });

        expect(client.batches.flat()).toHaveLength(2);
        expect(client.batches.flat()).not.toContain('x'.repeat(24_001));
        expect(result.computed).toBe(2);
        expect(result.remaining).toBe(1);
        expect(result.error).toContain('p-001');
    });
});
