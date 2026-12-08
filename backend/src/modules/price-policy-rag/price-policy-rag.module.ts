import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DatabasePool } from 'slonik';
import { PinoLogger } from 'nestjs-pino';
import { PG_POOL } from '../../database/postgres/database.constants';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { CATALOG_AGENT_CAPABILITY } from '../../shared/agent-capability';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import { ComputeEmbeddingsUseCase } from './application/use-cases/compute-embeddings.use-case';
import { GetCatalogOffersUseCase } from './application/use-cases/get-catalog-offers.use-case';
import { GetCatalogDetailsUseCase } from './application/use-cases/get-catalog-details.use-case';
import { RelatedCoursesFinder } from './application/related-courses-finder';
import { SearchCatalogUseCase } from './application/use-cases/search-catalog.use-case';
import { SeedCatalogSnapshotUseCase } from './application/use-cases/seed-catalog-snapshot.use-case';
import { CatalogDetailsQueryPort } from './domain/ports/catalog-details-query.port';
import { CatalogDictionaryReaderPort } from './domain/ports/catalog-dictionary-reader.port';
import { CatalogOffersQueryPort } from './domain/ports/catalog-offers-query.port';
import { CatalogSearchQueryPort } from './domain/ports/catalog-search-query.port';
import { EmbeddingClientPort } from './domain/ports/embedding-client.port';
import { RerankerPort } from './domain/ports/reranker.port';
import { EmbeddingClient } from './infrastructure/openrouter/embedding-client';
import { Reranker } from './infrastructure/openrouter/reranker';
import { CatalogDetailsQuery } from './infrastructure/persistence/catalog-details-query';
import { CatalogDictionaryReader } from './infrastructure/persistence/catalog-dictionary-reader';
import { CatalogStore } from './infrastructure/persistence/catalog-store';
import { CatalogOffersQuery } from './infrastructure/persistence/catalog-offers-query';
import { CatalogSearchQuery } from './infrastructure/persistence/catalog-search-query';
import { CatalogSnapshotFile } from './infrastructure/persistence/catalog-snapshot-file';
import { CatalogSnapshotStore } from './infrastructure/persistence/catalog-snapshot-store';
import { CatalogAgentCapability } from './interface/agent/catalog-agent.capability';
import { registerCatalogErrorStatuses } from './interface/catalog-error-status';
import { CatalogOffersController } from './interface/http/catalog-offers.controller';
import { CatalogMcpController } from './interface/mcp/catalog-mcp.controller';
import { CatalogMcpTokenGuard } from './interface/mcp/catalog-mcp-token.guard';
import { CatalogSnapshotSeeder } from './interface/startup/catalog-snapshot.seeder';
import { CATALOG_AGENT_CONFIG, PRICE_POLICY_RAG_CONFIG } from './price-policy-rag.config';

/**
 * Каталог программ и курсов: поиск, детали и агент каталога. Без ключа OpenRouter
 * эмбеддинги и реранкинг отключены (поиск идёт по BM25). CLI загрузчика модуль не использует.
 * При старте пустой каталог заливается из снимка `db/seeds/catalog-snapshot.json.gz`.
 */
@Module({
    imports: [PostgresModule],
    controllers: [CatalogOffersController, CatalogMcpController],
    providers: [
        CatalogMcpTokenGuard,
        {
            provide: CatalogOffersQueryPort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogOffersQueryPort =>
                new CatalogOffersQuery(pool),
        },
        {
            provide: GetCatalogOffersUseCase,
            inject: [CatalogOffersQueryPort],
            useFactory: (query: CatalogOffersQueryPort): GetCatalogOffersUseCase =>
                new GetCatalogOffersUseCase(query),
        },
        {
            provide: CatalogDictionaryReaderPort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogDictionaryReaderPort =>
                new CatalogDictionaryReader(
                    pool,
                    PRICE_POLICY_RAG_CONFIG.base.dictionaryCacheTtlMs,
                ),
        },
        {
            provide: CatalogSearchQueryPort,
            inject: [PG_POOL, CatalogDictionaryReaderPort],
            useFactory: (
                pool: DatabasePool,
                dictionaries: CatalogDictionaryReaderPort,
            ): CatalogSearchQueryPort => new CatalogSearchQuery(pool, dictionaries),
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
                    model: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                    fetchImpl: fetch,
                    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
                    random: Math.random,
                });
            },
        },
        {
            // Расчёт эмбеддингов (D11) для воркера редактора каталога; без ключа OpenRouter - null.
            provide: ComputeEmbeddingsUseCase,
            inject: [PG_POOL, EmbeddingClientPort],
            useFactory: (
                pool: DatabasePool,
                embeddings: EmbeddingClientPort | null,
            ): ComputeEmbeddingsUseCase | null =>
                embeddings === null
                    ? null
                    : new ComputeEmbeddingsUseCase(new CatalogStore(pool), embeddings),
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
                    model: PRICE_POLICY_RAG_CONFIG.base.rerankModel,
                    documentChars: PRICE_POLICY_RAG_CONFIG.base.rerankDocumentChars,
                    fetchImpl: fetch,
                });
            },
        },
        {
            provide: RelatedCoursesFinder,
            inject: [CatalogSearchQueryPort, CatalogDictionaryReaderPort, RerankerPort, PinoLogger],
            useFactory: (
                search: CatalogSearchQueryPort,
                dictionaries: CatalogDictionaryReaderPort,
                reranker: RerankerPort | null,
                logger: PinoLogger,
            ): RelatedCoursesFinder =>
                new RelatedCoursesFinder(search, dictionaries, reranker, logger, {
                    embeddingModel: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                    limit: PRICE_POLICY_RAG_CONFIG.base.relatedCoursesLimit,
                    fallbackLimit: PRICE_POLICY_RAG_CONFIG.base.relatedCoursesFallbackLimit,
                    minScore: PRICE_POLICY_RAG_CONFIG.base.relatedCoursesMinScore,
                    timeoutMs: PRICE_POLICY_RAG_CONFIG.base.relatedCoursesTimeoutMs,
                    candidates: PRICE_POLICY_RAG_CONFIG.base.rerankCandidates,
                }),
        },
        {
            provide: SearchCatalogUseCase,
            inject: [
                CatalogSearchQueryPort,
                CatalogDictionaryReaderPort,
                EmbeddingClientPort,
                RerankerPort,
                PinoLogger,
                RelatedCoursesFinder,
            ],
            useFactory: (
                search: CatalogSearchQueryPort,
                dictionaries: CatalogDictionaryReaderPort,
                embeddings: EmbeddingClientPort | null,
                reranker: RerankerPort | null,
                logger: PinoLogger,
                related: RelatedCoursesFinder,
            ): SearchCatalogUseCase =>
                new SearchCatalogUseCase(
                    search,
                    dictionaries,
                    embeddings,
                    reranker,
                    logger,
                    {
                        embeddingModel: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                        embeddingTimeoutMs: PRICE_POLICY_RAG_CONFIG.base.embeddingTimeoutMs,
                        rerankTimeoutMs: PRICE_POLICY_RAG_CONFIG.base.rerankTimeoutMs,
                        rerankCandidates: PRICE_POLICY_RAG_CONFIG.base.rerankCandidates,
                    },
                    related,
                ),
        },
        {
            provide: GetCatalogDetailsUseCase,
            inject: [CatalogDetailsQueryPort],
            useFactory: (details: CatalogDetailsQueryPort): GetCatalogDetailsUseCase =>
                new GetCatalogDetailsUseCase(details),
        },
        {
            provide: SeedCatalogSnapshotUseCase,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): SeedCatalogSnapshotUseCase =>
                new SeedCatalogSnapshotUseCase(
                    new CatalogSnapshotStore(pool),
                    new CatalogSnapshotFile(),
                ),
        },
        CatalogSnapshotSeeder,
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
                        responseMaxChars: PRICE_POLICY_RAG_CONFIG.base.maxToolResponseChars,
                        detailsAllResponseMaxChars:
                            PRICE_POLICY_RAG_CONFIG.base.maxDetailsAllResponseChars,
                    },
                    createChatModel(config, CATALOG_AGENT_CONFIG.model),
                ),
        },
    ],
    exports: [CATALOG_AGENT_CAPABILITY, ComputeEmbeddingsUseCase],
})
export class PricePolicyRagModule implements OnModuleInit {
    onModuleInit(): void {
        registerCatalogErrorStatuses();
    }
}
