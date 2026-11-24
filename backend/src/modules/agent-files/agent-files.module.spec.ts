import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it } from 'vitest';
import { FILES_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { FindOwnedFilesUseCase } from '../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../files/application/open-file-for-processing.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { FilesModule } from '../files/files.module';
import { AgentFilesModule } from './agent-files.module';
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
                load: [
                    () => ({
                        AGENT_WORKSPACE_MAX_FILES: 20,
                        AGENT_WORKSPACE_MAX_MB: 100,
                        VISION_MAX_SIDE_PX: 2000,
                    }),
                ],
            }),
            LoggerStub,
            AgentFilesModule,
        ],
    })
        .overrideModule(FilesModule)
        .useModule(FilesModuleStub)
        .compile();
    return module.get<FilesAgentCapability>(FILES_AGENT_CAPABILITY);
}

afterEach(() => {
    process.env = { ...original };
});

describe('AgentFilesModule', () => {
    it('разрешает провайдеры и отдаёт возможность под FILES_AGENT_CAPABILITY', async () => {
        const capability = await resolve({ VISION_MODEL: 'vision-x' });

        expect(capability).toBeInstanceOf(FilesAgentCapability);
        expect(capability.name).toBe('files');
        expect(capability.mode).toBe('fork');
    });

    it('без VISION_MODEL тоже собирается', async () => {
        const capability = await resolve({});

        expect(capability).toBeInstanceOf(FilesAgentCapability);
    });
});
