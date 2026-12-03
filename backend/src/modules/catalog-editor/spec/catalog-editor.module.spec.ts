import { getQueueToken } from '@nestjs/bullmq';
import { Global, Module, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../../../database/postgres/database.constants';
import { PostgresModule } from '../../../database/postgres/postgres.module';
import { findErrorStatus } from '../../../shared/http/error-status.registry';
import { ACCESS_SCOPE_RESOLVER } from '../../auth/auth.tokens';
import { AuthModule } from '../../auth/auth.module';
import { CatalogEditorModule } from '../catalog-editor.module';
import { CatalogEditAccessPort } from '../domain/ports/catalog-edit-access.port';
import { CatalogEditorQueuePort } from '../domain/ports/catalog-editor-queue.port';
import { CATALOG_EDITOR_QUEUE_NAME } from '../infrastructure/queue/catalog-editor-queue.constants';
import { CatalogEditorQueueModule } from '../infrastructure/queue/catalog-editor-queue.module';
import { CatalogEditorWorker } from '../infrastructure/queue/catalog-editor.worker';
import { CatalogEditorPageController } from '../interface/http/catalog-editor-page.controller';
import { CatalogRecordsController } from '../interface/http/catalog-records.controller';
import { CatalogReferenceController } from '../interface/http/catalog-reference.controller';

const values: Record<string, unknown> = {
    OPENROUTER_API_KEY: 'sk-or-test',
    OPENROUTER_BASE_URL: 'https://openrouter.test/api/v1',
};

@Global()
@Module({
    providers: [{ provide: ConfigService, useValue: { get: (key: string) => values[key] } }],
    exports: [ConfigService],
})
class FakeInfrastructureModule {}

@Module({
    providers: [{ provide: PG_POOL, useValue: {} }],
    exports: [PG_POOL],
})
class FakePostgresModule {}

@Module({
    providers: [
        {
            provide: ACCESS_SCOPE_RESOLVER,
            useValue: {
                effective: vi.fn().mockResolvedValue({ permissions: new Set(['catalog.edit']) }),
            },
        },
    ],
    exports: [ACCESS_SCOPE_RESOLVER],
})
class FakeAuthModule {}

const queueToken = getQueueToken(CATALOG_EDITOR_QUEUE_NAME);

@Module({
    providers: [{ provide: queueToken, useValue: { add: vi.fn() } }],
    exports: [queueToken],
})
class FakeQueueModule {}

describe('CatalogEditorModule', () => {
    let app: INestApplication | undefined;

    afterEach(async () => {
        await app?.close();
        app = undefined;
    });

    async function createApp(): Promise<INestApplication> {
        const moduleRef = await Test.createTestingModule({
            imports: [
                FakeInfrastructureModule,
                LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
                CatalogEditorModule,
            ],
        })
            .overrideModule(PostgresModule)
            .useModule(FakePostgresModule)
            .overrideModule(AuthModule)
            .useModule(FakeAuthModule)
            .overrideModule(CatalogEditorQueueModule)
            .useModule(FakeQueueModule)
            // Без Redis воркер не запускается.
            .overrideProvider(CatalogEditorWorker)
            .useValue({})
            .compile();
        const nestApp = moduleRef.createNestApplication({ logger: false });
        await nestApp.init();
        return nestApp;
    }

    it('собирается с заглушкой AuthModule и отдаёт три контроллера', async () => {
        app = await createApp();
        for (const controller of [
            CatalogRecordsController,
            CatalogReferenceController,
            CatalogEditorPageController,
        ]) {
            expect(app.get(controller)).toBeInstanceOf(controller);
        }
    });

    it('право catalog.edit берётся из ACCESS_SCOPE_RESOLVER', async () => {
        app = await createApp();
        await expect(app.get(CatalogEditAccessPort).canEdit('user-1')).resolves.toBe(true);
    });

    it('порт очереди доступен', async () => {
        app = await createApp();
        expect(app.get(CatalogEditorQueuePort)).toBeDefined();
    });

    it('регистрирует коды ошибок при старте', async () => {
        app = await createApp();
        expect(findErrorStatus('CATALOG_EDIT_CONFLICT')).toBe(409);
        expect(findErrorStatus('CATALOG_EDIT_FORBIDDEN')).toBe(403);
    });
});
