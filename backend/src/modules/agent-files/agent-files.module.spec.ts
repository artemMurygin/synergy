import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILES_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { FindOwnedFilesUseCase } from '../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../files/application/open-file-for-processing.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { GetEmployeeUseCase } from '../auth/application/get-employee.use-case';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import type * as AgentFilesConfigModule from './agent-files.config';
import { AgentFilesModule } from './agent-files.module';
import { GoogleApiClients } from './infrastructure/google/google-api-clients';
import { FilesAgentCapability } from './interface/agent/files-agent.capability';

@Global()
@Module({
    providers: [
        {
            provide: PinoLogger,
            useFactory: () => new PinoLogger({ pinoHttp: { level: 'silent' } }),
        },
    ],
    exports: [PinoLogger],
})
class LoggerStub {}

@Module({
    providers: [
        { provide: FindOwnedFilesUseCase, useValue: {} },
        { provide: OpenFileForProcessingUseCase, useValue: {} },
        { provide: StoreGeneratedFileUseCase, useValue: {} },
    ],
    exports: [FindOwnedFilesUseCase, OpenFileForProcessingUseCase, StoreGeneratedFileUseCase],
})
class FilesModuleStub {}

@Module({
    providers: [{ provide: GetEmployeeUseCase, useValue: { execute: vi.fn() } }],
    exports: [GetEmployeeUseCase],
})
class AuthModuleStub {}

const clientsCreated = vi.hoisted(() => ({ count: 0 }));
const profile = vi.hoisted(() => ({ sharedDriveId: null as string | null }));

vi.mock('./agent-files.config', async (importOriginal) => {
    const original = await importOriginal<typeof AgentFilesConfigModule>();
    return {
        ...original,
        resolveAgentFilesSettings: (
            config: Parameters<typeof original.resolveAgentFilesSettings>[0],
        ) =>
            original.resolveAgentFilesSettings(config, {
                google: { sharedDriveId: profile.sharedDriveId, folderId: null, templates: [] },
            }),
    };
});

vi.mock('./infrastructure/google/google-api-clients', async (importOriginal) => {
    const original = await importOriginal<Record<string, unknown>>();
    const Real = original.GoogleApiClients as new (options: unknown) => object;
    return {
        ...original,
        GoogleApiClients: class extends Real {
            constructor(options: unknown) {
                super(options);
                clientsCreated.count += 1;
            }
        },
    };
});

const original = { ...process.env };

async function resolve(env: Record<string, string>): Promise<FilesAgentCapability> {
    Object.assign(process.env, {
        OPENROUTER_API_KEY: 'key',
        AGENT_WORKSPACE_ROOT: '/nonexistent-agent-files-root',
        ...env,
    });
    const module = await Test.createTestingModule({
        imports: [
            ConfigModule.forRoot({
                isGlobal: true,
                ignoreEnvFile: true,
            }),
            LoggerStub,
            AgentFilesModule,
        ],
    })
        .overrideModule(FilesModule)
        .useModule(FilesModuleStub)
        .overrideModule(AuthModule)
        .useModule(AuthModuleStub)
        .compile();
    return module.get<FilesAgentCapability>(FILES_AGENT_CAPABILITY);
}

afterEach(() => {
    process.env = { ...original };
    clientsCreated.count = 0;
    profile.sharedDriveId = null;
});

const GOOGLE_ENV = {
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'sa@example.iam.gserviceaccount.com',
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: 'key',
};

function withDrive(sharedDriveId: string | null): void {
    profile.sharedDriveId = sharedDriveId;
}

const googleOf = (capability: FilesAgentCapability): unknown =>
    (capability as unknown as { google: unknown }).google;

describe('AgentFilesModule', () => {
    it('разрешает провайдеры и отдаёт возможность под FILES_AGENT_CAPABILITY', async () => {
        const capability = await resolve({});

        expect(capability).toBeInstanceOf(FilesAgentCapability);
        expect(capability.name).toBe('files');
        expect(capability.mode).toBe('fork');
    });

    it('без vision-модели (visionModel: null) тоже собирается', async () => {
        const capability = await resolve({});

        expect(capability).toBeInstanceOf(FilesAgentCapability);
    });

    it('Google выключен (нет sharedDriveId): инструменты не подключены, клиенты не создаются', async () => {
        withDrive(null);
        const capability = await resolve(GOOGLE_ENV);

        expect(googleOf(capability)).toBeNull();
        expect(clientsCreated.count).toBe(0);
    });

    it('Google выключен (нет кредов): инструменты не подключены', async () => {
        withDrive('drive-1');
        const capability = await resolve({});

        expect(googleOf(capability)).toBeNull();
        expect(clientsCreated.count).toBe(0);
    });

    it('Google включён: собираются адаптеры и use cases', async () => {
        withDrive('drive-1');
        const capability = await resolve(GOOGLE_ENV);

        const google = googleOf(capability) as { deps: Record<string, unknown> } | null;
        expect(google).not.toBeNull();
        expect(Object.keys(google?.deps ?? {}).sort()).toEqual(
            ['deliver', 'docs', 'files', 'sheets', 'slides', 'verify'].sort(),
        );
        expect(clientsCreated.count).toBe(1);
        expect(GoogleApiClients).toBeDefined();
    });
});
