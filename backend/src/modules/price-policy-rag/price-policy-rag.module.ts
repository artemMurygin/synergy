import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DatabasePool } from 'slonik';
import { PinoLogger } from 'nestjs-pino';
import { PG_POOL } from '../../database/postgres/database.constants';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { CATALOG_AGENT_CAPABILITY } from '../../shared/agent-capability';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import { GetCatalogDetailsUseCase } from './application/use-cases/get-catalog-details.use-case';
import { SearchCatalogUseCase } from './application/use-cases/search-catalog.use-case';
import { CatalogDetailsQueryPort } from './domain/ports/catalog-details-query.port';
import { CatalogSearchQueryPort } from './domain/ports/catalog-search-query.port';
import { EmbeddingClientPort } from './domain/ports/embedding-client.port';
import { RerankerPort } from './domain/ports/reranker.port';
import { EmbeddingClient } from './infrastructure/openrouter/embedding-client';
import { Reranker } from './infrastructure/openrouter/reranker';
import { CatalogDetailsQuery } from './infrastructure/persistence/catalog-details-query';
import { CatalogSearchQuery } from './infrastructure/persistence/catalog-search-query';
import { CatalogAgentCapability } from './interface/agent/catalog-agent.capability';
import { CATALOG_AGENT_CONFIG, PRICE_POLICY_RAG_CONFIG } from './price-policy-rag.config';

/**
 * Каталог программ и курсов: поиск, детали и агент каталога. Без ключа OpenRouter
 * эмбеддинги и реранкинг отключены (поиск идёт по BM25). CLI загрузчика модуль не использует.
 */
@Module({
    imports: [PostgresModule],
    providers: [
        {
            provide: CatalogSearchQueryPort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogSearchQueryPort =>
                new CatalogSearchQuery(pool),
        },
        {
            provide: CatalogDetailsQueryPort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogDetailsQueryPort =>
                new CatalogDetailsQuery(pool),
        },
        {
            provide: EmbeddingClientPort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): EmbeddingClientPort | null => {
                const apiKey = config.get('OPENROUTER_API_KEY', { infer: true });
                if (apiKey === undefined || apiKey === '') return null;
                return new EmbeddingClient({
                    baseUrl: config.get('OPENROUTER_BASE_URL', { infer: true }),
                    apiKey,
                    model: config.get('CATALOG_EMBEDDING_MODEL', { infer: true }),
                    fetchImpl: fetch,
                    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
                    random: Math.random,
                });
            },
        },
        {
            provide: RerankerPort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): RerankerPort | null => {
                const apiKey = config.get('OPENROUTER_API_KEY', { infer: true });
                if (apiKey === undefined || apiKey === '') return null;
                return new Reranker({
                    baseUrl: config.get('OPENROUTER_BASE_URL', { infer: true }),
                    apiKey,
                    model: config.get('CATALOG_RERANK_MODEL', { infer: true }),
                    documentChars: PRICE_POLICY_RAG_CONFIG.rerankDocumentChars,
                    fetchImpl: fetch,
                });
            },
        },
        {
            provide: SearchCatalogUseCase,
            inject: [
                CatalogSearchQueryPort,
                EmbeddingClientPort,
                RerankerPort,
                PinoLogger,
                ConfigService,
            ],
            useFactory: (
                search: CatalogSearchQueryPort,
                embeddings: EmbeddingClientPort | null,
                reranker: RerankerPort | null,
                logger: PinoLogger,
                config: ConfigService<Env, true>,
            ): SearchCatalogUseCase =>
                new SearchCatalogUseCase(search, embeddings, reranker, logger, {
                    embeddingModel: config.get('CATALOG_EMBEDDING_MODEL', { infer: true }),
                    embeddingTimeoutMs: PRICE_POLICY_RAG_CONFIG.embeddingTimeoutMs,
                    rerankTimeoutMs: PRICE_POLICY_RAG_CONFIG.rerankTimeoutMs,
                    rerankCandidates: PRICE_POLICY_RAG_CONFIG.rerankCandidates,
                }),
        },
        {
            provide: GetCatalogDetailsUseCase,
            inject: [CatalogDetailsQueryPort],
            useFactory: (details: CatalogDetailsQueryPort): GetCatalogDetailsUseCase =>
                new GetCatalogDetailsUseCase(details),
        },
        {
            provide: CATALOG_AGENT_CAPABILITY,
            inject: [ConfigService, SearchCatalogUseCase, GetCatalogDetailsUseCase],
            useFactory: (
                config: ConfigService<Env, true>,
                search: SearchCatalogUseCase,
                details: GetCatalogDetailsUseCase,
            ): CatalogAgentCapability =>
                new CatalogAgentCapability(
                    {
                        search,
                        details,
                        responseMaxChars: PRICE_POLICY_RAG_CONFIG.maxToolResponseChars,
                        detailsAllResponseMaxChars:
                            PRICE_POLICY_RAG_CONFIG.maxDetailsAllResponseChars,
                    },
                    createChatModel(config, CATALOG_AGENT_CONFIG.model),
                ),
        },
    ],
    exports: [CATALOG_AGENT_CAPABILITY],
})
export class PricePolicyRagModule {}
