import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../shared/config/env.schema';
import {
    FILES_AGENT_CAPABILITY,
    PRESENTATIONS_AGENT_CAPABILITY,
} from '../../shared/agent-capability';
import { assertSkillsPresent } from '../../shared/agent-skills';
import { createChatModel, type ChatModelSetting } from '../../shared/llm';
import { FilesModule } from '../files/files.module';
import {
    FILES_AGENT_CONFIG,
    PRESENTATIONS_AGENT_CONFIG,
    VISION_MAX_TOKENS,
    resolveAgentFilesSettings,
    type AgentFilesSettings,
} from './agent-files.config';
import { DocxUseCases } from './application/docx.use-cases';
import { ImportFileUseCase } from './application/import-file.use-case';
import {
    PRESENTATION_SETTINGS,
    PresentationUseCases,
    type PresentationSettings,
} from './application/presentation.use-cases';
import { RunScriptUseCase } from './application/run-script.use-case';
import {
    EXPORT_PDF_SETTINGS,
    ExportPdfUseCase,
    type ExportPdfSettings,
} from './application/export-pdf.use-case';
import { PublishFileUseCase } from './application/publish-file.use-case';
import { PublishedFileRegistries } from './application/published-file-registry';
import { VerificationLedgers } from './application/verification-ledgers';
import {
    VERIFY_OFFICE_FILE_SETTINGS,
    VerifyOfficeFileUseCase,
    type VerifyOfficeFileSettings,
} from './application/verify-office-file.use-case';
import { BrandCatalog } from './domain/brand/brand-catalog';
import { BrandCatalogReaderPort } from './domain/ports/brand-catalog-reader.port';
import { FileBrandCatalogReader } from './infrastructure/brand/file-brand-catalog-reader';
import { InstalledFontsPort } from './domain/ports/installed-fonts.port';
import { UsedTypefacesPort } from './domain/ports/used-typefaces.port';
import { OoxmlUsedTypefaces } from './infrastructure/ooxml-used-typefaces';
import { FcListInstalledFonts } from './infrastructure/brand/fc-list-installed-fonts';
import { BrandStartupCheck } from './interface/startup/brand-startup-check';
import { OoxmlValidatorPort } from './domain/ports/ooxml-validator.port';
import { OoxmlPackageValidator } from './infrastructure/ooxml-package-validator';
import { ScriptRunnerPort } from './domain/ports/script-runner.port';
import { WorkspaceInspectorPort } from './domain/ports/workspace-inspector.port';
import { DiskWorkspaceInspector } from './infrastructure/scripts/disk-workspace-inspector';
import { NodeScriptRunner } from './infrastructure/scripts/node-script-runner';
import { DocumentSkills } from './interface/agent/document-skills';
import type { ScriptToolDeps } from './interface/agent/file-tools';
import { ViewImageUseCase } from './application/view-image.use-case';
import { WorkspaceFactory } from './application/workspace-factory';
import { WorkspaceFilesUseCases } from './application/workspace-files.use-cases';
import { XlsxUseCases } from './application/xlsx.use-cases';
import { DocumentRendererPort } from './domain/ports/document-renderer.port';
import { DocumentReviewPort } from './domain/ports/document-review.port';
import { PageRasterizerPort } from './domain/ports/page-rasterizer.port';
import { PresentationPort } from './domain/ports/presentation.port';
import { ImageResizerPort } from './domain/ports/image-resizer.port';
import { SpreadsheetPort } from './domain/ports/spreadsheet.port';
import { UserFilesPort } from './domain/ports/user-files.port';
import { VisionPort } from './domain/ports/vision.port';
import { WordDocumentPort } from './domain/ports/word-document.port';
import { WorkspaceStoragePort } from './domain/ports/workspace-storage.port';
import { WorkspaceLimits } from './domain/workspace-limits';
import { DiskWorkspaceStorage } from './infrastructure/disk-workspace-storage';
import { DocxWordDocument } from './infrastructure/docx-word-document';
import { ExcelJsSpreadsheet } from './infrastructure/exceljs-spreadsheet';
import { DocumentRenderer } from './infrastructure/libreoffice/document-renderer';
import { RenderSemaphore } from './infrastructure/libreoffice/render-semaphore';
import { OpenAiDocumentReview } from './infrastructure/openai-document-review';
import { OpenAiVision, type VisionChatModel } from './infrastructure/openai-vision';
import { PdfJsPageRasterizer } from './infrastructure/pdfjs-page-rasterizer';
import { Presentation } from './infrastructure/presentation/presentation';
import { SharpImageResizer } from './infrastructure/sharp-image-resizer';
import { UserFilesAdapter } from './infrastructure/user-files.adapter';
import { ReadAttachedImagePort } from './contracts/read-attached-image.port';
import { ViewImageAttachedImageReader } from './infrastructure/view-image-attached-image-reader';
import { FilesAgentCapability } from './interface/agent/files-agent.capability';
import { PresentationsAgentCapability } from './interface/agent/presentations-agent.capability';

/** Vision-модель с ограничением токенов ответа на уровне самой модели. */
function visionChatModel(
    config: ConfigService<Env, true>,
    setting: ChatModelSetting,
): VisionChatModel {
    const model = createChatModel(config, setting);
    model.maxTokens = VISION_MAX_TOKENS;
    return { invoke: (messages) => model.invoke(messages) };
}

const SETTINGS = Symbol('AGENT_FILES_SETTINGS');
/** null при выключенном `scriptExecution.enabled`: `run_script` и `/scripts` не подключаются. */
const SCRIPT_TOOL_DEPS = Symbol('AGENT_FILES_SCRIPT_TOOL_DEPS');
/** null, если vision-модель не выбрана. */
const VISION_USE_CASE = Symbol('AGENT_FILES_VISION_USE_CASE');

/** Специалисты по файлам и презентациям: рабочая папка запуска, изображения, xlsx, docx, pptx, проверка; возможности под FILES_AGENT_CAPABILITY и PRESENTATIONS_AGENT_CAPABILITY. */
@Module({
    imports: [FilesModule],
    providers: [
        {
            provide: SETTINGS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): AgentFilesSettings =>
                resolveAgentFilesSettings(config),
        },
        {
            provide: BrandCatalogReaderPort,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): FileBrandCatalogReader =>
                new FileBrandCatalogReader(settings.brandRoot),
        },
        {
            provide: BrandCatalog,
            inject: [BrandCatalogReaderPort],
            useFactory: (reader: BrandCatalogReaderPort): Promise<BrandCatalog> => reader.read(),
        },
        {
            provide: InstalledFontsPort,
            useFactory: (): FcListInstalledFonts => new FcListInstalledFonts(),
        },
        BrandStartupCheck,
        {
            provide: WorkspaceLimits,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): WorkspaceLimits => settings.limits,
        },
        {
            provide: WorkspaceStoragePort,
            inject: [SETTINGS, PinoLogger],
            useFactory: (settings: AgentFilesSettings, logger: PinoLogger): DiskWorkspaceStorage =>
                new DiskWorkspaceStorage(settings.workspaceRoot, logger),
        },
        {
            provide: UserFilesPort,
            useClass: UserFilesAdapter,
        },
        { provide: ImageResizerPort, useClass: SharpImageResizer },
        { provide: SpreadsheetPort, useClass: ExcelJsSpreadsheet },
        { provide: WordDocumentPort, useClass: DocxWordDocument },
        { provide: PresentationPort, useClass: Presentation },
        { provide: PageRasterizerPort, useClass: PdfJsPageRasterizer },
        {
            provide: DocumentRendererPort,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): DocumentRenderer =>
                new DocumentRenderer({
                    executable: settings.libreOfficePath,
                    semaphore: new RenderSemaphore(settings.renderMaxConcurrent),
                    timeoutMs: settings.renderTimeoutMs,
                }),
        },
        {
            provide: DocumentReviewPort,
            inject: [ConfigService, SETTINGS, PinoLogger],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): OpenAiDocumentReview =>
                new OpenAiDocumentReview(createChatModel(config, settings.reviewModel), logger),
        },
        {
            provide: PRESENTATION_SETTINGS,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): PresentationSettings => ({
                readMaxChars: settings.presentationReadMaxChars,
            }),
        },
        {
            provide: VERIFY_OFFICE_FILE_SETTINGS,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): VerifyOfficeFileSettings => ({
                reviewMaxPages: settings.reviewMaxPages,
                reviewImageMaxSidePx: settings.reviewImageMaxSidePx,
                workDir: settings.renderWorkDir,
                reviewDesignMinScore: settings.reviewDesignMinScore,
                // Критерии читаются один раз при старте: нет файла — backend не стартует.
                rubric: readFileSync(settings.designRubricPath, 'utf8'),
            }),
        },
        {
            provide: VisionPort,
            inject: [ConfigService, SETTINGS, PinoLogger],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): OpenAiVision | null =>
                settings.visionModel === null
                    ? null
                    : new OpenAiVision(
                          visionChatModel(config, settings.visionModel),
                          VISION_MAX_TOKENS,
                          logger,
                      ),
        },
        PublishedFileRegistries,
        {
            provide: VerificationLedgers,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): VerificationLedgers =>
                new VerificationLedgers(settings.reviewMaxRounds),
        },
        WorkspaceFactory,
        ImportFileUseCase,
        WorkspaceFilesUseCases,
        XlsxUseCases,
        DocxUseCases,
        PresentationUseCases,
        {
            provide: VerifyOfficeFileUseCase,
            inject: [
                WorkspaceFactory,
                WorkspaceStoragePort,
                DocumentRendererPort,
                PageRasterizerPort,
                DocumentReviewPort,
                ImageResizerPort,
                VerificationLedgers,
                SpreadsheetPort,
                OoxmlValidatorPort,
                InstalledFontsPort,
                UsedTypefacesPort,
                BrandCatalog,
                VERIFY_OFFICE_FILE_SETTINGS,
                PinoLogger,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                storage: WorkspaceStoragePort,
                renderer: DocumentRendererPort,
                rasterizer: PageRasterizerPort,
                review: DocumentReviewPort,
                resizer: ImageResizerPort,
                ledgers: VerificationLedgers,
                spreadsheet: SpreadsheetPort,
                validator: OoxmlValidatorPort,
                installedFonts: InstalledFontsPort,
                usedTypefaces: UsedTypefacesPort,
                brand: BrandCatalog,
                settings: VerifyOfficeFileSettings,
                logger: PinoLogger,
            ): VerifyOfficeFileUseCase =>
                new VerifyOfficeFileUseCase(
                    factory,
                    storage,
                    renderer,
                    rasterizer,
                    review,
                    resizer,
                    ledgers,
                    spreadsheet,
                    validator,
                    installedFonts,
                    usedTypefaces,
                    [brand.fonts.display, brand.fonts.body],
                    settings,
                    logger,
                ),
        },
        PublishFileUseCase,
        {
            provide: EXPORT_PDF_SETTINGS,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): ExportPdfSettings => ({
                workDir: settings.renderWorkDir,
            }),
        },
        {
            provide: ExportPdfUseCase,
            inject: [
                WorkspaceFactory,
                WorkspaceStoragePort,
                DocumentRendererPort,
                VerificationLedgers,
                EXPORT_PDF_SETTINGS,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                storage: WorkspaceStoragePort,
                renderer: DocumentRendererPort,
                ledgers: VerificationLedgers,
                settings: ExportPdfSettings,
            ): ExportPdfUseCase =>
                new ExportPdfUseCase(factory, storage, renderer, ledgers, settings),
        },
        { provide: OoxmlValidatorPort, useClass: OoxmlPackageValidator },
        { provide: UsedTypefacesPort, useClass: OoxmlUsedTypefaces },
        {
            provide: ScriptRunnerPort,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): NodeScriptRunner =>
                new NodeScriptRunner({
                    memoryMb: settings.scriptExecution.limits.memoryMb,
                    outputMaxChars: settings.scriptExecution.limits.outputMaxChars,
                    brandRoot: settings.brandRoot,
                }),
        },
        { provide: WorkspaceInspectorPort, useClass: DiskWorkspaceInspector },
        {
            provide: RunScriptUseCase,
            inject: [
                WorkspaceFactory,
                VerificationLedgers,
                WorkspaceInspectorPort,
                ScriptRunnerPort,
                SETTINGS,
                PinoLogger,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                ledgers: VerificationLedgers,
                inspector: WorkspaceInspectorPort,
                runner: ScriptRunnerPort,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): RunScriptUseCase =>
                new RunScriptUseCase(
                    factory,
                    ledgers,
                    // Отдельный от рендера семафор: скрипты и LibreOffice не делят слоты.
                    new RenderSemaphore(settings.scriptExecution.limits.maxConcurrent),
                    inspector,
                    runner,
                    settings.scriptExecution.limits,
                    (workspaceId) => join(settings.workspaceRoot, workspaceId),
                    logger,
                ),
        },
        {
            provide: SCRIPT_TOOL_DEPS,
            inject: [RunScriptUseCase, SETTINGS],
            useFactory: (
                run: RunScriptUseCase,
                settings: AgentFilesSettings,
            ): ScriptToolDeps | null => {
                if (!settings.scriptExecution.enabled) return null;
                return { run, limits: settings.scriptExecution.limits };
            },
        },
        {
            provide: VISION_USE_CASE,
            inject: [UserFilesPort, ImageResizerPort, VisionPort, SETTINGS, PinoLogger],
            useFactory: (
                files: UserFilesPort,
                resizer: ImageResizerPort,
                vision: VisionPort | null,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): ViewImageUseCase | null =>
                vision === null
                    ? null
                    : new ViewImageUseCase(
                          files,
                          resizer,
                          vision,
                          settings.visionMaxSidePx,
                          logger,
                      ),
        },
        {
            provide: ReadAttachedImagePort,
            inject: [VISION_USE_CASE],
            useFactory: (viewImage: ViewImageUseCase | null): ReadAttachedImagePort =>
                new ViewImageAttachedImageReader(viewImage),
        },
        {
            provide: FILES_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                VISION_USE_CASE,
                ImportFileUseCase,
                WorkspaceFilesUseCases,
                XlsxUseCases,
                DocxUseCases,
                PresentationUseCases,
                VerifyOfficeFileUseCase,
                PublishFileUseCase,
                ExportPdfUseCase,
                SCRIPT_TOOL_DEPS,
                PinoLogger,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                viewImage: ViewImageUseCase | null,
                importFile: ImportFileUseCase,
                files: WorkspaceFilesUseCases,
                xlsx: XlsxUseCases,
                docx: DocxUseCases,
                presentation: PresentationUseCases,
                verify: VerifyOfficeFileUseCase,
                publish: PublishFileUseCase,
                exportPdf: ExportPdfUseCase,
                script: ScriptToolDeps | null,
                logger: PinoLogger,
            ): FilesAgentCapability => {
                assertSkillsPresent(
                    DocumentSkills.ROOT_DIR,
                    DocumentSkills.requiredSkills(script !== null),
                );
                return new FilesAgentCapability(
                    {
                        viewImage,
                        importFile,
                        files,
                        xlsx,
                        docx,
                        presentation,
                        verify,
                        publish,
                        exportPdf,
                        script,
                    },
                    createChatModel(config, FILES_AGENT_CONFIG.model),
                    logger,
                );
            },
        },
        {
            provide: PRESENTATIONS_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                ImportFileUseCase,
                WorkspaceFilesUseCases,
                XlsxUseCases,
                DocxUseCases,
                PresentationUseCases,
                VerifyOfficeFileUseCase,
                PublishFileUseCase,
                ExportPdfUseCase,
                SCRIPT_TOOL_DEPS,
                PinoLogger,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                importFile: ImportFileUseCase,
                files: WorkspaceFilesUseCases,
                xlsx: XlsxUseCases,
                docx: DocxUseCases,
                presentation: PresentationUseCases,
                verify: VerifyOfficeFileUseCase,
                publish: PublishFileUseCase,
                exportPdf: ExportPdfUseCase,
                script: ScriptToolDeps | null,
                logger: PinoLogger,
            ): PresentationsAgentCapability => {
                assertSkillsPresent(
                    DocumentSkills.ROOT_DIR,
                    DocumentSkills.requiredSkills(script !== null),
                );
                return new PresentationsAgentCapability(
                    {
                        viewImage: null,
                        importFile,
                        files,
                        xlsx,
                        docx,
                        presentation,
                        verify,
                        publish,
                        exportPdf,
                        script,
                    },
                    createChatModel(config, PRESENTATIONS_AGENT_CONFIG.model),
                    logger,
                );
            },
        },
    ],
    exports: [FILES_AGENT_CAPABILITY, PRESENTATIONS_AGENT_CAPABILITY, ReadAttachedImagePort],
})
export class AgentFilesModule {}
