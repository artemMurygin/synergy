import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it } from 'vitest';
import {
    FILES_AGENT_CAPABILITY,
    PRESENTATIONS_AGENT_CAPABILITY,
} from '../../shared/agent-capability';
import { FindOwnedFilesUseCase } from '../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../files/application/open-file-for-processing.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { FilesModule } from '../files/files.module';
import { AgentFilesModule } from './agent-files.module';
import { PresentationUseCases } from './application/presentation.use-cases';
import { VerificationLedgers } from './application/verification-ledgers';
import { VerifyOfficeFileUseCase } from './application/verify-office-file.use-case';
import { DocumentRendererPort } from './domain/ports/document-renderer.port';
import { PresentationPort } from './domain/ports/presentation.port';
import { TextMeasurePort } from './domain/ports/text-measure.port';
import { WordDocumentPort } from './domain/ports/word-document.port';
import { PresentationPlanner } from './domain/presentation/presentation-planner';
import { DocxWordDocument } from './infrastructure/docx-word-document';
import { DocumentRenderer } from './infrastructure/libreoffice/document-renderer';
import { Presentation } from './infrastructure/presentation/presentation';
import { TextMeasure } from './infrastructure/presentation/text-measure';
import { FilesAgentCapability } from './interface/agent/files-agent.capability';
import { PresentationsAgentCapability } from './interface/agent/presentations-agent.capability';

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

async function compile(env: Record<string, string>): Promise<TestingModule> {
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
        .compile();
    return module;
}

async function resolve(env: Record<string, string>): Promise<FilesAgentCapability> {
    const module = await compile(env);
    return module.get<FilesAgentCapability>(FILES_AGENT_CAPABILITY);
}

afterEach(() => {
    process.env = { ...original };
});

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

    it('отдаёт специалиста по презентациям под PRESENTATIONS_AGENT_CAPABILITY', async () => {
        const module = await compile({});
        const capability = module.get<PresentationsAgentCapability>(PRESENTATIONS_AGENT_CAPABILITY);

        expect(capability).toBeInstanceOf(PresentationsAgentCapability);
        expect(capability.name).toBe('presentations');
        expect(capability.mode).toBe('fork');
    });

    it('связывает порты презентаций, правки docx и рендера с адаптерами', async () => {
        const module = await compile({ LIBREOFFICE_PATH: '/opt/lo/soffice' });

        expect(module.get(PresentationPort)).toBeInstanceOf(Presentation);
        expect(module.get(TextMeasurePort)).toBeInstanceOf(TextMeasure);
        expect(module.get(WordDocumentPort)).toBeInstanceOf(DocxWordDocument);
        expect(module.get(DocumentRendererPort)).toBeInstanceOf(DocumentRenderer);
        expect(module.get(PresentationPlanner)).toBeInstanceOf(PresentationPlanner);
        expect(module.get(PresentationUseCases)).toBeInstanceOf(PresentationUseCases);
        expect(module.get(VerifyOfficeFileUseCase)).toBeInstanceOf(VerifyOfficeFileUseCase);
        expect(module.get(VerificationLedgers)).toBeInstanceOf(VerificationLedgers);
    });
});
