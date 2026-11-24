import { describe, expect, it } from 'vitest';
import { PRICE_POLICY_RAG_CONFIG } from './price-policy-rag.config';

describe('PRICE_POLICY_RAG_CONFIG', () => {
    it('keeps the embedding and rerank models in base', () => {
        expect(PRICE_POLICY_RAG_CONFIG.base.embeddingModel).toBe('openai/text-embedding-3-small');
        expect(PRICE_POLICY_RAG_CONFIG.base.rerankModel).toBe('cohere/rerank-v3.5');
    });

    it.each(['development', 'production'] as const)('has the same values in %s', (profile) => {
        expect(PRICE_POLICY_RAG_CONFIG.forProfile(profile)).toEqual(PRICE_POLICY_RAG_CONFIG.base);
    });
});
