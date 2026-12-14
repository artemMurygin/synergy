import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../shared/config/env.schema';
import { FILES_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { createChatModel, type ChatModelSetting } from '../../shared/llm';
import { GetEmployeeUseCase } from '../auth/application/get-employee.use-case';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import {
    FILES_AGENT_CONFIG,
    VISION_MAX_TOKENS,
    resolveAgentFilesSettings,
    type AgentFilesSettings,
} from './agent-files.config';
import { createFilesAgentGoogle } from './agent-files.google';
import { DocxUseCases } from './application/docx.use-cases';
import { ImportFileUseCase } from './application/import-file.use-case';
import { PublishFileUseCase } from './application/publish-file.use-case';
import { PublishedFileRegistries } from './application/published-file-registry';
import { ViewImageUseCase } from './application/view-image.use-case';
import { WorkspaceFactory } from './application/workspace-factory';
import { WorkspaceFilesUseCases } from './application/workspace-files.use-cases';
import { XlsxUseCases } from './application/xlsx.use-cases';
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
import { OpenAiVision, type VisionChatModel } from './infrastructure/openai-vision';
import { SharpImageResizer } from './infrastructure/sharp-image-resizer';
import { UserFilesAdapter } from './infrastructure/user-files.adapter';
import { ReadAttachedImagePort } from './contracts/read-attached-image.port';
import { ViewImageAttachedImageReader } from './infrastructure/view-image-attached-image-reader';
import {
    FilesAgentCapability,
    type FilesAgentGoogle,
} from './interface/agent/files-agent.capability';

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
/** null, если Google выключен: адаптеры и клиенты Google тогда не создаются. */
const GOOGLE = Symbol('AGENT_FILES_GOOGLE');
/** null, если vision-модель не выбрана. */
const VISION_USE_CASE = Symbol('AGENT_FILES_VISION_USE_CASE');

/** Специалист по файлам: рабочая папка запуска, изображения, xlsx, docx, Google-файлы (при включённой интеграции); возможность под FILES_AGENT_CAPABILITY. */
@Module({
    imports: [FilesModule, AuthModule],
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
        WorkspaceFactory,
        ImportFileUseCase,
        WorkspaceFilesUseCases,
        XlsxUseCases,
        DocxUseCases,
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
            provide: GOOGLE,
            inject: [
                ConfigService,
                SETTINGS,
                PublishFileUseCase,
                UserFilesPort,
                WorkspaceFactory,
                WorkspaceStoragePort,
                ImageResizerPort,
                GetEmployeeUseCase,
                PinoLogger,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: AgentFilesSettings,
                publish: PublishFileUseCase,
                userFiles: UserFilesPort,
                factory: WorkspaceFactory,
                storage: WorkspaceStoragePort,
                resizer: ImageResizerPort,
                getEmployee: GetEmployeeUseCase,
                logger: PinoLogger,
            ): FilesAgentGoogle | null =>
                settings.google.enabled
                    ? createFilesAgentGoogle({
                          config,
                          google: settings.google,
                          publish,
                          userFiles,
                          factory,
                          storage,
                          resizer,
                          getEmployee,
                          logger,
                      })
                    : null,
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
                PublishFileUseCase,
                GOOGLE,
                PinoLogger,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                viewImage: ViewImageUseCase | null,
                importFile: ImportFileUseCase,
                files: WorkspaceFilesUseCases,
                xlsx: XlsxUseCases,
                docx: DocxUseCases,
                publish: PublishFileUseCase,
                google: FilesAgentGoogle | null,
                logger: PinoLogger,
            ): FilesAgentCapability =>
                new FilesAgentCapability(
                    { viewImage, importFile, files, xlsx, docx, publish },
                    createChatModel(config, FILES_AGENT_CONFIG.model),
                    logger,
                    google,
                ),
        },
    ],
    exports: [FILES_AGENT_CAPABILITY, ReadAttachedImagePort],
})
export class AgentFilesModule {}
