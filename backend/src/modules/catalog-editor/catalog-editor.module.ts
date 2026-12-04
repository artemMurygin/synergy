import { resolve } from 'node:path';
import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { DatabasePool } from 'slonik';
import { PG_POOL } from '../../database/postgres/database.constants';
import { PostgresModule } from '../../database/postgres/postgres.module';
import type { Env } from '../../shared/config/env.schema';
import { AuthModule } from '../auth/auth.module';
import { ComputeEmbeddingsUseCase } from '../price-policy-rag/application/use-cases/compute-embeddings.use-case';
import { PricePolicyRagModule } from '../price-policy-rag/price-policy-rag.module';
import { CreateCatalogRecordUseCase } from './application/use-cases/create-catalog-record.use-case';
import { DeleteCatalogRecordUseCase } from './application/use-cases/delete-catalog-record.use-case';
import { EditCatalogRecordUseCase } from './application/use-cases/edit-catalog-record.use-case';
import { GetCatalogDictionariesUseCase } from './application/use-cases/get-catalog-dictionaries.use-case';
import { GetCatalogRecordUseCase } from './application/use-cases/get-catalog-record.use-case';
import { GetEditImpactUseCase } from './application/use-cases/get-edit-impact.use-case';
import { ListCatalogRecordsUseCase } from './application/use-cases/list-catalog-records.use-case';
import { ManageDictionariesUseCase } from './application/use-cases/manage-dictionaries.use-case';
import { ManageOrganisationsUseCase } from './application/use-cases/manage-organisations.use-case';
import { ManageQualificationProjectsUseCase } from './application/use-cases/manage-qualification-projects.use-case';
import { RebuildSearchDocumentsUseCase } from './application/use-cases/rebuild-search-documents.use-case';
import { RefreshCatalogEmbeddingsUseCase } from './application/use-cases/refresh-catalog-embeddings.use-case';
import { CATALOG_EDITOR_STATIC_DIR } from './catalog-editor.tokens';
import { CatalogEditAccessPort } from './domain/ports/catalog-edit-access.port';
import { CatalogEditorQueryPort } from './domain/ports/catalog-editor-query.port';
import { CatalogEditorQueuePort } from './domain/ports/catalog-editor-queue.port';
import { CatalogEditorStorePort } from './domain/ports/catalog-editor-store.port';
import { CatalogReferenceStorePort } from './domain/ports/catalog-reference-store.port';
import { CatalogEditAccess } from './infrastructure/auth/catalog-edit-access';
import { CatalogEditorQuery } from './infrastructure/persistence/catalog-editor-query';
import { readCatalogDictionaries } from '../price-policy-rag/infrastructure/persistence/catalog-dictionary-reader';
import { CatalogEditorStore } from './infrastructure/persistence/catalog-editor-store';
import { CatalogReferenceStore } from './infrastructure/persistence/catalog-reference-store';
import {
    CATALOG_DOCUMENTS_REBUILDING,
    CATALOG_EDITOR_EMBEDDINGS_ENABLED,
    CATALOG_EMBEDDINGS_REFRESHING,
    type CatalogEmbeddingsRefreshing,
} from './infrastructure/queue/catalog-editor-queue.constants';
import { CatalogEditorQueueModule } from './infrastructure/queue/catalog-editor-queue.module';
import { CatalogEditorQueue } from './infrastructure/queue/catalog-editor.queue';
import { CatalogEditorWorker } from './infrastructure/queue/catalog-editor.worker';
import { registerCatalogEditorErrorStatuses } from './interface/catalog-editor-error-status';
import { CatalogEditorPageController } from './interface/http/catalog-editor-page.controller';
import { CatalogRecordsController } from './interface/http/catalog-records.controller';
import { CatalogReferenceController } from './interface/http/catalog-reference.controller';

const hasKey = (config: ConfigService<Env, true>): boolean => {
    const apiKey = config.get('OPENROUTER_API_KEY', { infer: true });
    return apiKey !== undefined && apiKey !== '';
};

/**
 * Редактор каталога программ и курсов (D11): HTTP `/catalog/editor/**`, страница `/catalog-editor`,
 * фоновые задачи пересборки документов и эмбеддингов. Право `catalog.edit` берётся из AuthModule.
 */
@Module({
    imports: [PostgresModule, AuthModule, CatalogEditorQueueModule, PricePolicyRagModule],
    controllers: [
        CatalogRecordsController,
        CatalogReferenceController,
        CatalogEditorPageController,
    ],
    providers: [
        {
            provide: CATALOG_EDITOR_STATIC_DIR,
            useValue: resolve(process.cwd(), 'static/catalog-editor'),
        },
        { provide: CatalogEditAccessPort, useClass: CatalogEditAccess },
        {
            provide: CATALOG_EDITOR_EMBEDDINGS_ENABLED,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): boolean => hasKey(config),
        },
        { provide: CatalogEditorQueuePort, useClass: CatalogEditorQueue },
        {
            provide: CatalogEditorStorePort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogEditorStorePort =>
                new CatalogEditorStore(pool, readCatalogDictionaries),
        },
        {
            provide: CatalogEditorQueryPort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogEditorQueryPort =>
                new CatalogEditorQuery(pool),
        },
        {
            provide: CatalogReferenceStorePort,
            inject: [PG_POOL],
            useFactory: (pool: DatabasePool): CatalogReferenceStorePort =>
                new CatalogReferenceStore(pool),
        },
        ListCatalogRecordsUseCase,
        GetCatalogRecordUseCase,
        CreateCatalogRecordUseCase,
        EditCatalogRecordUseCase,
        DeleteCatalogRecordUseCase,
        {
            provide: GetCatalogDictionariesUseCase,
            inject: [CatalogEditAccessPort, CatalogEditorQueryPort],
            useFactory: (
                access: CatalogEditAccessPort,
                query: CatalogEditorQueryPort,
            ): GetCatalogDictionariesUseCase => new GetCatalogDictionariesUseCase(access, query),
        },
        {
            provide: GetEditImpactUseCase,
            inject: [CatalogEditAccessPort, CatalogEditorQueryPort],
            useFactory: (
                access: CatalogEditAccessPort,
                query: CatalogEditorQueryPort,
            ): GetEditImpactUseCase => new GetEditImpactUseCase(access, query),
        },
        {
            provide: ManageOrganisationsUseCase,
            inject: [
                CatalogEditAccessPort,
                CatalogReferenceStorePort,
                CatalogEditorQueryPort,
                CatalogEditorQueuePort,
                PinoLogger,
            ],
            useFactory: (
                access: CatalogEditAccessPort,
                store: CatalogReferenceStorePort,
                query: CatalogEditorQueryPort,
                queue: CatalogEditorQueuePort,
                logger: PinoLogger,
            ): ManageOrganisationsUseCase =>
                new ManageOrganisationsUseCase(access, store, query, queue, logger),
        },
        {
            provide: ManageQualificationProjectsUseCase,
            inject: [CatalogEditAccessPort, CatalogReferenceStorePort, CatalogEditorQueryPort],
            useFactory: (
                access: CatalogEditAccessPort,
                store: CatalogReferenceStorePort,
                query: CatalogEditorQueryPort,
            ): ManageQualificationProjectsUseCase =>
                new ManageQualificationProjectsUseCase(access, store, query),
        },
        {
            provide: ManageDictionariesUseCase,
            inject: [
                CatalogEditAccessPort,
                CatalogReferenceStorePort,
                CatalogEditorQueryPort,
                CatalogEditorQueuePort,
                PinoLogger,
            ],
            useFactory: (
                access: CatalogEditAccessPort,
                store: CatalogReferenceStorePort,
                query: CatalogEditorQueryPort,
                queue: CatalogEditorQueuePort,
                logger: PinoLogger,
            ): ManageDictionariesUseCase =>
                new ManageDictionariesUseCase(access, store, query, queue, logger),
        },
        {
            provide: RebuildSearchDocumentsUseCase,
            inject: [CatalogEditorStorePort, CatalogEditorQueryPort, CatalogEditorQueuePort],
            useFactory: (
                store: CatalogEditorStorePort,
                query: CatalogEditorQueryPort,
                queue: CatalogEditorQueuePort,
            ): RebuildSearchDocumentsUseCase =>
                new RebuildSearchDocumentsUseCase(store, query, queue),
        },
        {
            provide: CATALOG_DOCUMENTS_REBUILDING,
            useExisting: RebuildSearchDocumentsUseCase,
        },
        {
            // Без ключа OpenRouter эмбеддинги не ставятся в очередь (D8): задача - пустая.
            provide: CATALOG_EMBEDDINGS_REFRESHING,
            inject: [ComputeEmbeddingsUseCase],
            useFactory: (compute: ComputeEmbeddingsUseCase | null): CatalogEmbeddingsRefreshing =>
                compute === null
                    ? { execute: () => Promise.resolve(undefined) }
                    : new RefreshCatalogEmbeddingsUseCase(compute),
        },
        CatalogEditorWorker,
    ],
})
export class CatalogEditorModule implements OnModuleInit {
    onModuleInit(): void {
        registerCatalogEditorErrorStatuses();
    }
}
