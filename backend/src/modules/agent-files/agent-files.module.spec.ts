import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import type * as SkillsModule from '../../shared/agent-skills';
import { afterEach, describe, expect, it, vi } from 'vitest';

const skillsCheck = vi.hoisted(() => ({ fail: false }));

vi.mock('../../shared/agent-skills', async (importOriginal) => {
    const actual = await importOriginal<typeof SkillsModule>();
    return {
        ...actual,
        assertSkillsPresent: (rootDir: string, required: readonly string[]): void => {
            if (skillsCheck.fail) throw new Error('Agent skills are missing');
            actual.assertSkillsPresent(rootDir, required);
        },
    };
});
import {
    FILES_AGENT_CAPABILITY,
    PRESENTATIONS_AGENT_CAPABILITY,
} from '../../shared/agent-capability';
import { FindOwnedFilesUseCase } from '../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../files/application/open-file-for-processing.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { FilesModule } from '../files/files.module';
import { BrandCatalogReaderPort } from './domain/ports/brand-catalog-reader.port';
import { AgentFilesModule } from './agent-files.module';
import { PresentationUseCases } from './application/presentation.use-cases';
import { VerificationLedgers } from './application/verification-ledgers';
import { VerifyOfficeFileUseCase } from './application/verify-office-file.use-case';
import { RunScriptUseCase } from './application/run-script.use-case';
import {
    VERIFY_OFFICE_FILE_SETTINGS,
    type VerifyOfficeFileSettings,
} from './application/verify-office-file.use-case';
import { OoxmlValidatorPort } from './domain/ports/ooxml-validator.port';
import { ScriptRunnerPort } from './domain/ports/script-runner.port';
import { WorkspaceInspectorPort } from './domain/ports/workspace-inspector.port';
import { OoxmlPackageValidator } from './infrastructure/ooxml-package-validator';
import { DiskWorkspaceInspector } from './infrastructure/scripts/disk-workspace-inspector';
import { NodeScriptRunner } from './infrastructure/scripts/node-script-runner';
import { DocumentRendererPort } from './domain/ports/document-renderer.port';
import { PresentationPort } from './domain/ports/presentation.port';
import { WordDocumentPort } from './domain/ports/word-document.port';
import { DocxWordDocument } from './infrastructure/docx-word-document';
import { DocumentRenderer } from './infrastructure/libreoffice/document-renderer';
import { Presentation } from './infrastructure/presentation/presentation';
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
        // Шрифтов бренда в репозитории нет (кладутся в образ): чтение каталога подменяем.
        .overrideProvider(BrandCatalogReaderPort)
        .useValue({
            read: () => Promise.resolve({ fonts: { display: 'Onest', body: 'Raleway' } }),
        })
        .compile();
    return module;
}

async function resolve(env: Record<string, string>): Promise<FilesAgentCapability> {
    const module = await compile(env);
    return module.get<FilesAgentCapability>(FILES_AGENT_CAPABILITY);
}

afterEach(() => {
    skillsCheck.fail = false;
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
        expect(module.get(WordDocumentPort)).toBeInstanceOf(DocxWordDocument);
        expect(module.get(DocumentRendererPort)).toBeInstanceOf(DocumentRenderer);
        expect(module.get(PresentationUseCases)).toBeInstanceOf(PresentationUseCases);
        expect(module.get(VerifyOfficeFileUseCase)).toBeInstanceOf(VerifyOfficeFileUseCase);
        expect(module.get(VerificationLedgers)).toBeInstanceOf(VerificationLedgers);
    });

    it('связывает порты запуска скриптов, проверки пакета и RunScriptUseCase', async () => {
        const module = await compile({});

        expect(module.get(ScriptRunnerPort)).toBeInstanceOf(NodeScriptRunner);
        expect(module.get(WorkspaceInspectorPort)).toBeInstanceOf(DiskWorkspaceInspector);
        expect(module.get(OoxmlValidatorPort)).toBeInstanceOf(OoxmlPackageValidator);
        expect(module.get(RunScriptUseCase)).toBeInstanceOf(RunScriptUseCase);
    });

    it('читает критерии один раз при старте и берёт порог из конфига', async () => {
        const module = await compile({});
        const settings = module.get<VerifyOfficeFileSettings>(VERIFY_OFFICE_FILE_SETTINGS);

        expect(settings.reviewDesignMinScore).toBe(4);
        expect(settings.rubric.length).toBeGreaterThan(0);
    });

    it('не стартует без обязательного SKILL.md', async () => {
        skillsCheck.fail = true;

        await expect(compile({})).rejects.toThrow(/skills are missing/i);
    });
});
