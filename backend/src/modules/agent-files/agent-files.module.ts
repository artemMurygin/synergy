import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../shared/config/env.schema';
import {
    FILES_AGENT_CAPABILITY,
    PRESENTATIONS_AGENT_CAPABILITY,
} from '../../shared/agent-capability';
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
import { PublishFileUseCase } from './application/publish-file.use-case';
import { PublishedFileRegistries } from './application/published-file-registry';
import { VerificationLedgers } from './application/verification-ledgers';
import {
    VERIFY_OFFICE_FILE_SETTINGS,
    VerifyOfficeFileUseCase,
    type VerifyOfficeFileSettings,
} from './application/verify-office-file.use-case';
import { ViewImageUseCase } from './application/view-image.use-case';
import { WorkspaceFactory } from './application/workspace-factory';
import { WorkspaceFilesUseCases } from './application/workspace-files.use-cases';
import { XlsxUseCases } from './application/xlsx.use-cases';
import { DocumentRendererPort } from './domain/ports/document-renderer.port';
import { DocumentReviewPort } from './domain/ports/document-review.port';
import { PageRasterizerPort } from './domain/ports/page-rasterizer.port';
import { PresentationPort } from './domain/ports/presentation.port';
import { TextMeasurePort } from './domain/ports/text-measure.port';
import { PresentationPlanner } from './domain/presentation/presentation-planner';
import { TextFitter } from './domain/presentation/text-fitter';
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
import { TextMeasure } from './infrastructure/presentation/text-measure';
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
        { provide: TextMeasurePort, useClass: TextMeasure },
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
            provide: PresentationPlanner,
            inject: [TextMeasurePort],
            useFactory: (measure: TextMeasurePort): PresentationPlanner =>
                new PresentationPlanner(new TextFitter(measure)),
        },
        {
            provide: PRESENTATION_SETTINGS,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): PresentationSettings => ({
                theme: settings.presentationTheme,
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
                    settings,
                    logger,
                ),
        },
        PublishFileUseCase,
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
                logger: PinoLogger,
            ): FilesAgentCapability =>
                new FilesAgentCapability(
                    { viewImage, importFile, files, xlsx, docx, presentation, verify, publish },
                    createChatModel(config, FILES_AGENT_CONFIG.model),
                    logger,
                ),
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
                logger: PinoLogger,
            ): PresentationsAgentCapability =>
                new PresentationsAgentCapability(
                    {
                        viewImage: null,
                        importFile,
                        files,
                        xlsx,
                        docx,
                        presentation,
                        verify,
                        publish,
                    },
                    createChatModel(config, PRESENTATIONS_AGENT_CONFIG.model),
                    logger,
                ),
        },
    ],
    exports: [FILES_AGENT_CAPABILITY, PRESENTATIONS_AGENT_CAPABILITY, ReadAttachedImagePort],
})
export class AgentFilesModule {}
